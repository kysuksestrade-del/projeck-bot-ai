package com.local.tradingbot;

import android.app.Activity;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.view.ViewGroup;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.SocketTimeoutException;
import java.net.URL;
import java.net.URLEncoder;
import java.net.UnknownHostException;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.regex.Pattern;

import javax.net.ssl.SSLException;

public class MainActivity extends Activity {
    private static final int FILE_CHOOSER_REQUEST = 1001;

    // Bridge data pasar: hanya HTTPS ke dua host tetap, tanpa redirect, tanpa URL bebas dari JS.
    private static final String YAHOO_HOST = "query1.finance.yahoo.com";
    private static final String TWELVE_HOST = "api.twelvedata.com";
    private static final int MAX_RESPONSE_BYTES = 2 * 1024 * 1024;
    private static final int CONNECT_TIMEOUT_MS = 12000;
    private static final int READ_TIMEOUT_MS = 18000;
    private static final Pattern REQUEST_ID_PATTERN = Pattern.compile("^[A-Za-z0-9_-]{1,64}$");
    private static final Pattern YAHOO_SYMBOL_PATTERN = Pattern.compile("^[A-Za-z0-9=^._-]{1,24}$");
    private static final Pattern TWELVE_SYMBOL_PATTERN = Pattern.compile("^[A-Za-z0-9/._-]{1,32}$");
    private static final Pattern API_KEY_PATTERN = Pattern.compile("^[A-Za-z0-9._-]{8,128}$");

    private WebView webView;
    private ValueCallback<Uri[]> filePathCallback;
    private volatile ExecutorService marketExecutor;

    private static final class MarketException extends Exception {
        final int status;

        MarketException(int status, String message) {
            super(message);
            this.status = status;
        }
    }

    private static final class MarketResult {
        final int status;
        final String body;

        MarketResult(int status, String body) {
            this.status = status;
            this.body = body;
        }
    }

    private final class MarketBridge {
        @JavascriptInterface
        public void fetchMarket(final String requestId, final String provider, final String symbol, final String interval, final String apiKey) {
            if (requestId == null || !REQUEST_ID_PATTERN.matcher(requestId).matches()) {
                return;
            }
            final ExecutorService executor = marketExecutor;
            if (executor == null) {
                deliverError(requestId, 0, "Aplikasi sedang ditutup.");
                return;
            }
            try {
                executor.execute(new Runnable() {
                    @Override
                    public void run() {
                        try {
                            MarketResult result = requestMarket(provider, symbol, interval, apiKey);
                            deliverResult(requestId, result.status, result.body);
                        } catch (MarketException error) {
                            deliverError(requestId, error.status, error.getMessage());
                        } catch (Exception error) {
                            // Jangan pernah mencetak URL/exception mentah: bisa memuat API key.
                            deliverError(requestId, 0, "Gagal mengambil data pasar. Periksa koneksi internet.");
                        }
                    }
                });
            } catch (Exception rejected) {
                deliverError(requestId, 0, "Layanan data pasar sedang sibuk. Coba lagi.");
            }
        }
    }

    private static String encode(String value) {
        try {
            return URLEncoder.encode(value, "UTF-8");
        } catch (Exception error) {
            return "";
        }
    }

    private static long yahooPeriodDays(String interval) {
        if ("1m".equals(interval)) return 3L;
        if ("5m".equals(interval)) return 10L;
        if ("15m".equals(interval)) return 30L;
        if ("1h".equals(interval)) return 150L;
        if ("1d".equals(interval)) return 1095L;
        return -1L;
    }

    private static boolean isTwelveInterval(String interval) {
        return "1min".equals(interval)
                || "5min".equals(interval)
                || "15min".equals(interval)
                || "30min".equals(interval)
                || "1h".equals(interval)
                || "4h".equals(interval)
                || "1day".equals(interval);
    }

    private static String httpErrorMessage(String provider, int status) {
        if (status == 401 || status == 403) {
            if ("twelvedata".equals(provider)) {
                return "API key Twelve Data ditolak atau tidak valid (HTTP " + status + ").";
            }
            return "Provider menolak permintaan (HTTP " + status + ").";
        }
        if (status == 404) return "Simbol tidak ditemukan di provider (HTTP 404).";
        if (status == 429) return "Batas permintaan provider tercapai (HTTP 429). Coba lagi beberapa saat lagi.";
        if (status == 400 || status == 422) {
            return "Permintaan ditolak provider (HTTP " + status + "). Periksa simbol dan timeframe.";
        }
        if (status >= 500) return "Provider sedang gangguan (HTTP " + status + "). Coba lagi nanti.";
        return "Provider mengembalikan status HTTP " + status + ".";
    }

    private MarketResult requestMarket(String provider, String symbol, String interval, String apiKey) throws MarketException {
        String prov = provider == null ? "" : provider.trim().toLowerCase();
        String sym = symbol == null ? "" : symbol.trim();
        String tf = interval == null ? "" : interval.trim();
        String urlString;

        if ("yahoo".equals(prov)) {
            if (!YAHOO_SYMBOL_PATTERN.matcher(sym).matches()) {
                throw new MarketException(0, "Simbol Yahoo Finance tidak valid.");
            }
            long days = yahooPeriodDays(tf);
            if (days < 0) throw new MarketException(0, "Interval Yahoo Finance tidak didukung.");
            long nowSec = System.currentTimeMillis() / 1000L;
            long period1 = nowSec - days * 86400L;
            urlString = "https://" + YAHOO_HOST + "/v8/finance/chart/" + encode(sym)
                    + "?interval=" + tf
                    + "&period1=" + period1
                    + "&period2=" + nowSec
                    + "&includePrePost=false";
        } else if ("twelvedata".equals(prov)) {
            if (!TWELVE_SYMBOL_PATTERN.matcher(sym).matches()) {
                throw new MarketException(0, "Simbol Twelve Data tidak valid.");
            }
            if (!isTwelveInterval(tf)) throw new MarketException(0, "Interval Twelve Data tidak didukung.");
            String key = apiKey == null ? "" : apiKey.trim();
            if (!API_KEY_PATTERN.matcher(key).matches()) {
                throw new MarketException(0, "API key Twelve Data wajib diisi (8-128 karakter tanpa spasi).");
            }
            urlString = "https://" + TWELVE_HOST + "/time_series?symbol=" + encode(sym)
                    + "&interval=" + tf
                    + "&outputsize=1500&timezone=UTC&apikey=" + encode(key);
        } else {
            throw new MarketException(0, "Provider data tidak didukung.");
        }

        HttpURLConnection conn = null;
        try {
            URL url = new URL(urlString);
            conn = (HttpURLConnection) url.openConnection();
            conn.setRequestMethod("GET");
            conn.setConnectTimeout(CONNECT_TIMEOUT_MS);
            conn.setReadTimeout(READ_TIMEOUT_MS);
            conn.setInstanceFollowRedirects(false);
            conn.setUseCaches(false);
            conn.setRequestProperty("Accept", "application/json");
            conn.setRequestProperty("Accept-Encoding", "identity");
            conn.setRequestProperty("User-Agent", "Mozilla/5.0 (Linux; Android 14; Mobile) TradingBot/1.0");

            int status = conn.getResponseCode();
            if (status < 200 || status >= 300) {
                throw new MarketException(status, httpErrorMessage(prov, status));
            }
            InputStream in = conn.getInputStream();
            try {
                ByteArrayOutputStream out = new ByteArrayOutputStream();
                byte[] buffer = new byte[8192];
                int total = 0;
                int read;
                while ((read = in.read(buffer)) != -1) {
                    total += read;
                    if (total > MAX_RESPONSE_BYTES) {
                        throw new MarketException(413, "Respons provider terlalu besar.");
                    }
                    out.write(buffer, 0, read);
                }
                return new MarketResult(status, new String(out.toByteArray(), StandardCharsets.UTF_8));
            } finally {
                try {
                    in.close();
                } catch (IOException ignored) {
                    // abaikan
                }
            }
        } catch (MarketException error) {
            throw error;
        } catch (SocketTimeoutException error) {
            throw new MarketException(0, "Permintaan data ke provider timeout. Coba lagi.");
        } catch (UnknownHostException error) {
            throw new MarketException(0, "Tidak ada koneksi internet atau host provider tidak ditemukan.");
        } catch (SSLException error) {
            throw new MarketException(0, "Koneksi aman (HTTPS) ke provider gagal.");
        } catch (IOException error) {
            throw new MarketException(0, "Gagal mengambil data pasar. Periksa koneksi internet.");
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    private void deliverResult(final String requestId, final int status, final String body) {
        String js = "window.__tradingMarketResponse&&window.__tradingMarketResponse("
                + JSONObject.quote(requestId) + ",true," + status + ","
                + JSONObject.quote(body == null ? "" : body) + "," + JSONObject.quote("") + ");";
        deliverJs(js);
    }

    private void deliverError(final String requestId, final int status, final String message) {
        String js = "window.__tradingMarketResponse&&window.__tradingMarketResponse("
                + JSONObject.quote(requestId) + ",false," + status + ","
                + JSONObject.quote("") + "," + JSONObject.quote(message == null ? "" : message) + ");";
        deliverJs(js);
    }

    private void deliverJs(final String js) {
        runOnUiThread(new Runnable() {
            @Override
            public void run() {
                WebView view = webView;
                if (view == null || isFinishing()) return;
                view.evaluateJavascript(js, null);
            }
        });
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        marketExecutor = Executors.newSingleThreadExecutor();

        webView = new WebView(this);
        webView.setBackgroundColor(Color.rgb(11, 18, 32));
        webView.setLayoutParams(new ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT));

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setAllowFileAccess(true);
        settings.setAllowContentAccess(true);
        settings.setAllowFileAccessFromFileURLs(false);
        settings.setAllowUniversalAccessFromFileURLs(false);
        settings.setLoadsImagesAutomatically(true);
        settings.setCacheMode(WebSettings.LOAD_NO_CACHE);
        settings.setBuiltInZoomControls(false);
        settings.setDisplayZoomControls(false);
        settings.setSupportZoom(false);

        webView.addJavascriptInterface(new MarketBridge(), "TradingNative");

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                if (uri == null || !"file".equals(uri.getScheme())) {
                    return true;
                }
                String path = uri.getPath();
                return path == null || !path.startsWith("/android_asset/");
            }
        });

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (filePathCallback != null) {
                    filePathCallback.onReceiveValue(null);
                    filePathCallback = null;
                }
                filePathCallback = callback;
                try {
                    Intent intent = params.createIntent();
                    startActivityForResult(intent, FILE_CHOOSER_REQUEST);
                    return true;
                } catch (Exception error) {
                    filePathCallback = null;
                    return false;
                }
            }
        });

        setContentView(webView);
        webView.loadUrl("file:///android_asset/www/index.html");
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        if (requestCode != FILE_CHOOSER_REQUEST) {
            super.onActivityResult(requestCode, resultCode, data);
            return;
        }
        if (filePathCallback == null) {
            return;
        }
        Uri[] results = null;
        if (resultCode == Activity.RESULT_OK && data != null) {
            if (data.getClipData() != null) {
                int count = data.getClipData().getItemCount();
                results = new Uri[count];
                for (int i = 0; i < count; i++) {
                    results[i] = data.getClipData().getItemAt(i).getUri();
                }
            } else if (data.getData() != null) {
                results = new Uri[] { data.getData() };
            }
        }
        filePathCallback.onReceiveValue(results);
        filePathCallback = null;
    }

    @Override
    public void onBackPressed() {
        if (webView != null && webView.canGoBack()) {
            webView.goBack();
        } else {
            super.onBackPressed();
        }
    }

    @Override
    protected void onDestroy() {
        ExecutorService executor = marketExecutor;
        marketExecutor = null;
        if (executor != null) executor.shutdownNow();
        if (webView != null) {
            webView.removeJavascriptInterface("TradingNative");
            webView.loadUrl("about:blank");
            webView.stopLoading();
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }
}
