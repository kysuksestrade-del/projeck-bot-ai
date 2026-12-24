import { buildSavingsTrackerFiles } from './localSavingsBuilder.js';
import { analyzeLocalProject, detectLocalAppType } from './localProjectPlanner.js';
import { buildVariantFiles } from './localVariantBuilders.js';
import { runLocalQualityGate } from './localQualityGate.js';

export function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (char) => {
    const map = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
    return map[char];
  });
}

function textToHtmlParagraphs(value, fallback) {
  const text = String(value ?? '').trim() || fallback;
  return text
    .split(/\n{2,}/)
    .map((paragraph) => `<p>${escapeHtml(paragraph).replace(/\n/g, '<br>')}</p>`)
    .join('\n            ');
}

function buildHtml({ businessName, tagline, description, aboutText, slug, yearTarget }) {
  const safeName = escapeHtml(businessName);
  const safeTagline = escapeHtml(tagline);
  const safeDescription = escapeHtml(description);
  const safeAbout = textToHtmlParagraphs(aboutText, description);
  return `<!DOCTYPE html>
<html lang="id">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="description" content="${safeDescription}">
  <meta name="theme-color" content="#0f172a">
  <title>${safeName} — ${safeTagline}</title>
  <link rel="stylesheet" href="./styles.css">
</head>
<body>
  <a class="skip-link" href="#konten">Lewati ke konten utama</a>

  <header class="site-header" id="header">
    <div class="container header-inner">
      <a class="brand" href="#beranda" aria-label="${safeName} - beranda">
        <span class="brand-mark" aria-hidden="true">${escapeHtml(businessName.trim().charAt(0).toUpperCase() || 'W')}</span>
        <span class="brand-name">${safeName}</span>
      </a>
      <button class="nav-toggle" id="nav-toggle" type="button" aria-expanded="false" aria-controls="nav-menu" aria-label="Buka menu navigasi">
        <span></span><span></span><span></span>
      </button>
      <nav class="nav-menu" id="nav-menu" aria-label="Navigasi utama">
        <a href="#beranda">Beranda</a>
        <a href="#layanan">Layanan</a>
        <a href="#tentang">Tentang</a>
        <a class="nav-cta" href="#kontak">Hubungi Kami</a>
      </nav>
    </div>
  </header>

  <main id="konten">
    <section class="hero" id="beranda">
      <div class="hero-glow hero-glow-one" aria-hidden="true"></div>
      <div class="hero-glow hero-glow-two" aria-hidden="true"></div>
      <div class="container hero-grid">
        <div class="hero-copy" data-reveal>
          <span class="eyebrow"><span class="eyebrow-dot" aria-hidden="true"></span>Solusi Digital Terpercaya</span>
          <h1>${safeName}<span class="heading-accent">${safeTagline}</span></h1>
          <p class="hero-lead">${safeDescription}</p>
          <div class="hero-actions">
            <a class="btn btn-primary" href="#kontak">Mulai Konsultasi
              <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>
            </a>
            <a class="btn btn-ghost" href="#layanan">Lihat Layanan</a>
          </div>
          <ul class="hero-points" aria-label="Keunggulan">
            <li><svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M20 6 9 17l-5-5" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>Tampilan responsif di semua perangkat</li>
            <li><svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M20 6 9 17l-5-5" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>Mudah dihubungi langsung dari website</li>
            <li><svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M20 6 9 17l-5-5" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>Siap dikembangkan sesuai kebutuhan bisnis</li>
          </ul>
        </div>
        <div class="hero-card" data-reveal>
          <div class="hero-card-top">
            <span class="status-pill"><span class="status-dot" aria-hidden="true"></span>Website Aktif</span>
            <span class="hero-card-label">${safeName}</span>
          </div>
          <div class="mock-window" aria-hidden="true">
            <div class="mock-bar"><span></span><span></span><span></span></div>
            <div class="mock-body">
              <div class="mock-line mock-line-lg"></div>
              <div class="mock-line"></div>
              <div class="mock-line mock-line-sm"></div>
              <div class="mock-cards">
                <div class="mock-card"><span></span><span></span><span></span></div>
                <div class="mock-card mock-card-accent"><span></span><span></span><span></span></div>
                <div class="mock-card"><span></span><span></span><span></span></div>
              </div>
              <div class="mock-button"></div>
            </div>
          </div>
          <div class="hero-card-footer">
            <div><strong>Profil</strong><span>Layanan &amp; informasi</span></div>
            <div><strong>Kontak</strong><span>Formulir langsung</span></div>
            <div><strong>Mobile</strong><span>Tampil optimal</span></div>
          </div>
        </div>
      </div>
    </section>

    <section class="section" id="layanan">
      <div class="container">
        <div class="section-head" data-reveal>
          <span class="section-kicker">Apa yang kami hadirkan</span>
          <h2>Layanan yang dirancang untuk <span>kemudahan Anda</span></h2>
          <p>Setiap bagian website disusun agar pengunjung cepat memahami nilai yang Anda tawarkan dan mudah menghubungi Anda.</p>
        </div>
        <div class="cards-grid">
          <article class="service-card" data-reveal>
            <div class="service-icon" aria-hidden="true">
              <svg viewBox="0 0 24 24" width="26" height="26"><rect x="3" y="4" width="18" height="14" rx="2" fill="none" stroke="currentColor" stroke-width="2"/><path d="M8 21h8M12 18v3" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>
            </div>
            <h3>Profil &amp; Informasi</h3>
            <p>Menyajikan identitas, layanan, dan informasi penting ${safeName} secara jelas, rapi, dan mudah dipahami pengunjung.</p>
          </article>
          <article class="service-card service-card-featured" data-reveal>
            <div class="service-icon" aria-hidden="true">
              <svg viewBox="0 0 24 24" width="26" height="26"><path d="M12 3l2.7 5.7 6.3.9-4.6 4.4 1.1 6.2L12 17.3 6.5 20.2l1.1-6.2L3 9.6l6.3-.9L12 3z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>
            </div>
            <h3>Pengalaman Modern</h3>
            <p>Tampilan bersih dan responsif yang membuat pengunjung nyaman membaca informasi dari ponsel maupun komputer.</p>
          </article>
          <article class="service-card" data-reveal>
            <div class="service-icon" aria-hidden="true">
              <svg viewBox="0 0 24 24" width="26" height="26"><path d="M21 15a4 4 0 0 1-4 4H8l-5 3V7a4 4 0 0 1 4-4h10a4 4 0 0 1 4 4v8z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="M8 9h8M8 13h5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>
            </div>
            <h3>Kontak Cepat</h3>
            <p>Formulir pesan terhubung ke backend website sehingga setiap pertanyaan pelanggan tercatat dengan aman.</p>
          </article>
        </div>
      </div>
    </section>

    <section class="section section-alt" id="tentang">
      <div class="container about-grid">
        <div class="about-copy" data-reveal>
          <span class="section-kicker">Tentang ${safeName}</span>
          <h2>Lebih dekat dengan <span>${safeName}</span></h2>
          <div class="about-text">
            ${safeAbout}
          </div>
          <a class="text-link" href="#kontak">Ada pertanyaan? Hubungi kami
            <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>
          </a>
        </div>
        <div class="about-panel" data-reveal>
          <h3>Mengapa memilih kami?</h3>
          <ul class="check-list">
            <li><span aria-hidden="true">✓</span>Informasi tersusun jelas dan mudah ditemukan</li>
            <li><span aria-hidden="true">✓</span>Tampilan profesional di ponsel, tablet, dan desktop</li>
            <li><span aria-hidden="true">✓</span>Komunikasi langsung melalui formulir kontak</li>
            <li><span aria-hidden="true">✓</span>Siap dikembangkan mengikuti pertumbuhan bisnis</li>
          </ul>
        </div>
      </div>
    </section>

    <section class="section" id="kontak">
      <div class="container contact-grid">
        <div class="contact-copy" data-reveal>
          <span class="section-kicker">Hubungi kami</span>
          <h2>Mari bicarakan <span>kebutuhan Anda</span></h2>
          <p>Kirimkan pertanyaan atau kebutuhan Anda melalui formulir. Pesan akan tersimpan dan dapat segera ditindaklanjuti oleh tim ${safeName}.</p>
          <div class="contact-note">
            <strong>Respon yang jelas</strong>
            <span>Sertakan kebutuhan, pertanyaan, atau kendala Anda secara singkat agar kami dapat membantu lebih tepat.</span>
          </div>
        </div>
        <form class="contact-form" id="contact-form" data-reveal novalidate>
          <div class="field">
            <label for="name">Nama lengkap</label>
            <input id="name" name="name" type="text" autocomplete="name" placeholder="Contoh: Budi Santoso" required minlength="2" maxlength="100">
          </div>
          <div class="field">
            <label for="email">Email</label>
            <input id="email" name="email" type="email" autocomplete="email" placeholder="nama@email.com" required maxlength="190">
          </div>
          <div class="field">
            <label for="message">Pesan</label>
            <textarea id="message" name="message" rows="5" placeholder="Tuliskan kebutuhan atau pertanyaan Anda..." required minlength="10" maxlength="2000"></textarea>
          </div>
          <button class="btn btn-primary btn-block" id="submit-button" type="submit">Kirim Pesan</button>
          <p class="form-status" id="form-status" role="status" aria-live="polite"></p>
        </form>
      </div>
    </section>
  </main>

  <footer class="site-footer">
    <div class="container footer-inner">
      <div class="footer-brand">
        <span class="brand-mark" aria-hidden="true">${escapeHtml(businessName.trim().charAt(0).toUpperCase() || 'W')}</span>
        <div><strong>${safeName}</strong><span>${safeTagline}</span></div>
      </div>
      <p class="footer-copy">© <span id="year">${yearTarget}</span> ${safeName}. Seluruh hak cipta dilindungi.</p>
      <p class="footer-meta">Proyek: ${escapeHtml(slug)}</p>
    </div>
  </footer>

  <script src="./app.js" defer></script>
</body>
</html>
`;
}

const TEMPLATE_STYLES = `:root {
  --navy: #0f172a;
  --ink: #1e293b;
  --muted: #64748b;
  --line: #e2e8f0;
  --bg: #f8fafc;
  --white: #ffffff;
  --primary: #2563eb;
  --primary-dark: #1d4ed8;
  --teal: #0d9488;
  --radius: 18px;
  --shadow-sm: 0 1px 2px rgba(15, 23, 42, 0.06);
  --shadow-md: 0 18px 45px -20px rgba(15, 23, 42, 0.28);
  --font: "Segoe UI", system-ui, -apple-system, BlinkMacSystemFont, "Helvetica Neue", Arial, sans-serif;
}

* { box-sizing: border-box; }
html { scroll-behavior: smooth; }
body {
  margin: 0;
  font-family: var(--font);
  color: var(--ink);
  background: var(--bg);
  line-height: 1.65;
  -webkit-font-smoothing: antialiased;
}
img, svg { display: block; max-width: 100%; }
a { color: inherit; text-decoration: none; }
button, input, textarea { font: inherit; }
.container { width: min(1120px, calc(100% - 40px)); margin: 0 auto; }

.skip-link {
  position: absolute; left: -999px; top: 12px; z-index: 100;
  background: var(--navy); color: var(--white); padding: 10px 16px; border-radius: 10px;
}
.skip-link:focus { left: 16px; }

/* Header */
.site-header {
  position: sticky; top: 0; z-index: 50;
  background: rgba(255, 255, 255, 0.86);
  backdrop-filter: blur(14px);
  border-bottom: 1px solid transparent;
  transition: border-color 0.25s ease, box-shadow 0.25s ease;
}
.site-header.scrolled { border-color: var(--line); box-shadow: var(--shadow-sm); }
.header-inner { display: flex; align-items: center; justify-content: space-between; gap: 20px; min-height: 76px; }
.brand { display: inline-flex; align-items: center; gap: 12px; font-weight: 800; color: var(--navy); letter-spacing: -0.02em; }
.brand-mark {
  width: 40px; height: 40px; display: inline-grid; place-items: center;
  border-radius: 12px; color: var(--white); font-weight: 800;
  background: linear-gradient(135deg, var(--primary), var(--teal));
  box-shadow: 0 8px 18px -8px rgba(37, 99, 235, 0.8);
}
.brand-name { max-width: 230px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.nav-menu { display: flex; align-items: center; gap: 28px; font-size: 0.95rem; font-weight: 600; color: #334155; }
.nav-menu a:not(.nav-cta):hover { color: var(--primary); }
.nav-cta {
  padding: 10px 18px; border-radius: 999px; color: var(--white);
  background: var(--navy); transition: transform 0.2s ease, background 0.2s ease;
}
.nav-cta:hover { background: var(--primary); transform: translateY(-1px); }
.nav-toggle {
  display: none; width: 44px; height: 44px; border: 1px solid var(--line); border-radius: 12px;
  background: var(--white); cursor: pointer; padding: 11px 10px;
}
.nav-toggle span { display: block; height: 2px; background: var(--navy); border-radius: 2px; margin: 4px 0; transition: transform 0.2s ease, opacity 0.2s ease; }
.nav-toggle[aria-expanded="true"] span:nth-child(1) { transform: translateY(6px) rotate(45deg); }
.nav-toggle[aria-expanded="true"] span:nth-child(2) { opacity: 0; }
.nav-toggle[aria-expanded="true"] span:nth-child(3) { transform: translateY(-6px) rotate(-45deg); }

/* Hero */
.hero { position: relative; overflow: hidden; padding: 82px 0 96px; background: linear-gradient(180deg, #ffffff 0%, #f1f5ff 100%); }
.hero-glow { position: absolute; border-radius: 50%; filter: blur(10px); pointer-events: none; }
.hero-glow-one { width: 460px; height: 460px; background: radial-gradient(circle, rgba(37, 99, 235, 0.16), transparent 65%); top: -140px; right: -80px; }
.hero-glow-two { width: 380px; height: 380px; background: radial-gradient(circle, rgba(13, 148, 136, 0.15), transparent 65%); bottom: -160px; left: -120px; }
.hero-grid { position: relative; display: grid; grid-template-columns: minmax(0, 1.08fr) minmax(0, 0.92fr); gap: 60px; align-items: center; }
.eyebrow {
  display: inline-flex; align-items: center; gap: 9px; padding: 7px 14px; margin-bottom: 22px;
  border-radius: 999px; border: 1px solid #dbe4ff; background: #ffffff; color: var(--primary-dark);
  font-size: 0.82rem; font-weight: 700; letter-spacing: 0.02em;
}
.eyebrow-dot { width: 8px; height: 8px; border-radius: 50%; background: var(--teal); box-shadow: 0 0 0 4px rgba(13, 148, 136, 0.15); }
.hero h1 { margin: 0 0 20px; font-size: clamp(2.25rem, 4.6vw, 3.7rem); line-height: 1.08; letter-spacing: -0.04em; color: var(--navy); font-weight: 800; }
.heading-accent { display: block; margin-top: 10px; font-size: 0.58em; line-height: 1.2; letter-spacing: -0.025em; font-weight: 700; background: linear-gradient(90deg, var(--primary), var(--teal)); -webkit-background-clip: text; background-clip: text; color: transparent; }
.hero-lead { margin: 0 0 30px; max-width: 560px; font-size: 1.08rem; color: #475569; }
.hero-actions { display: flex; flex-wrap: wrap; gap: 12px; margin-bottom: 30px; }
.btn {
  display: inline-flex; align-items: center; justify-content: center; gap: 9px;
  min-height: 50px; padding: 12px 24px; border: 1px solid transparent; border-radius: 14px;
  font-weight: 700; cursor: pointer; transition: transform 0.2s ease, box-shadow 0.2s ease, background 0.2s ease;
}
.btn:hover { transform: translateY(-2px); }
.btn-primary { color: var(--white); background: linear-gradient(135deg, var(--primary), #1e40af); box-shadow: 0 16px 30px -14px rgba(37, 99, 235, 0.9); }
.btn-primary:hover { box-shadow: 0 20px 34px -12px rgba(37, 99, 235, 0.95); }
.btn-ghost { color: var(--navy); background: var(--white); border-color: var(--line); box-shadow: var(--shadow-sm); }
.btn-ghost:hover { border-color: #bfdbfe; color: var(--primary-dark); }
.btn-block { width: 100%; }
.btn:disabled { opacity: 0.7; cursor: wait; transform: none; }
.hero-points { list-style: none; margin: 0; padding: 0; display: grid; gap: 10px; color: #475569; font-size: 0.95rem; }
.hero-points li { display: flex; align-items: center; gap: 10px; }
.hero-points svg { color: var(--teal); flex: 0 0 auto; }

.hero-card {
  padding: 22px; border-radius: 26px; background: linear-gradient(160deg, #0f172a 0%, #172554 100%);
  color: #e2e8f0; box-shadow: 0 34px 70px -30px rgba(15, 23, 42, 0.65);
  border: 1px solid rgba(255, 255, 255, 0.08);
}
.hero-card-top { display: flex; justify-content: space-between; align-items: center; gap: 12px; margin-bottom: 18px; font-size: 0.8rem; }
.status-pill { display: inline-flex; align-items: center; gap: 8px; padding: 5px 11px; border-radius: 999px; background: rgba(13, 148, 136, 0.18); color: #5eead4; font-weight: 700; }
.status-dot { width: 7px; height: 7px; border-radius: 50%; background: #2dd4bf; }
.hero-card-label { color: #94a3b8; max-width: 55%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.mock-window { border-radius: 18px; overflow: hidden; background: #ffffff; box-shadow: 0 20px 35px -20px rgba(0, 0, 0, 0.55); }
.mock-bar { display: flex; gap: 6px; padding: 12px 14px; background: #f1f5f9; border-bottom: 1px solid #e2e8f0; }
.mock-bar span { width: 9px; height: 9px; border-radius: 50%; background: #cbd5e1; }
.mock-bar span:first-child { background: #fb7185; }
.mock-bar span:nth-child(2) { background: #fbbf24; }
.mock-bar span:nth-child(3) { background: #34d399; }
.mock-body { padding: 24px 22px 22px; }
.mock-line { height: 10px; border-radius: 999px; background: #e2e8f0; margin-bottom: 10px; width: 78%; }
.mock-line-lg { height: 18px; width: 62%; background: #cbd5e1; margin-bottom: 14px; }
.mock-line-sm { width: 46%; margin-bottom: 20px; }
.mock-cards { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; margin-bottom: 20px; }
.mock-card { display: grid; gap: 6px; padding: 12px 10px; border-radius: 12px; background: #f8fafc; border: 1px solid #e2e8f0; }
.mock-card span { display: block; height: 6px; border-radius: 999px; background: #e2e8f0; }
.mock-card span:first-child { width: 26px; height: 26px; border-radius: 9px; background: #bfdbfe; margin-bottom: 2px; }
.mock-card span:last-child { width: 65%; }
.mock-card-accent { background: linear-gradient(135deg, #2563eb, #0d9488); border-color: transparent; }
.mock-card-accent span { background: rgba(255, 255, 255, 0.42); }
.mock-card-accent span:first-child { background: rgba(255, 255, 255, 0.85); }
.mock-button { width: 112px; height: 30px; border-radius: 10px; background: var(--primary); }
.hero-card-footer { display: grid; grid-template-columns: repeat(3, 1fr); gap: 12px; padding-top: 18px; }
.hero-card-footer div { display: grid; gap: 2px; }
.hero-card-footer strong { color: #ffffff; font-size: 0.85rem; }
.hero-card-footer span { color: #94a3b8; font-size: 0.72rem; line-height: 1.35; }

/* Sections */
.section { padding: 96px 0; }
.section-alt { background: var(--white); border-top: 1px solid var(--line); border-bottom: 1px solid var(--line); }
.section-head { max-width: 660px; margin: 0 auto 48px; text-align: center; }
.section-kicker { display: inline-block; margin-bottom: 12px; color: var(--primary-dark); font-size: 0.82rem; font-weight: 800; letter-spacing: 0.08em; text-transform: uppercase; }
.section h2 { margin: 0 0 16px; color: var(--navy); font-size: clamp(1.8rem, 3.2vw, 2.55rem); line-height: 1.18; letter-spacing: -0.03em; }
.section h2 span { color: var(--primary); }
.section-head p { margin: 0; color: var(--muted); font-size: 1.03rem; }

.cards-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 22px; }
.service-card {
  padding: 30px 28px; border-radius: var(--radius); background: var(--white); border: 1px solid var(--line);
  box-shadow: var(--shadow-sm); transition: transform 0.25s ease, box-shadow 0.25s ease, border-color 0.25s ease;
}
.service-card:hover { transform: translateY(-5px); box-shadow: var(--shadow-md); border-color: #bfdbfe; }
.service-icon { width: 54px; height: 54px; display: grid; place-items: center; margin-bottom: 20px; border-radius: 15px; color: var(--primary-dark); background: #eff6ff; }
.service-card-featured { background: linear-gradient(160deg, #0f172a, #172554); border-color: transparent; color: #e2e8f0; }
.service-card-featured h3 { color: #ffffff; }
.service-card-featured p { color: #cbd5e1; }
.service-card-featured .service-icon { color: #99f6e4; background: rgba(13, 148, 136, 0.22); }
.service-card h3 { margin: 0 0 10px; font-size: 1.18rem; color: var(--navy); letter-spacing: -0.01em; }
.service-card p { margin: 0; color: var(--muted); font-size: 0.96rem; }

.about-grid { display: grid; grid-template-columns: minmax(0, 1.1fr) minmax(0, 0.9fr); gap: 60px; align-items: center; }
.about-copy .section-kicker { margin-bottom: 10px; }
.about-text { color: #475569; font-size: 1.02rem; }
.about-text p { margin: 0 0 14px; }
.text-link { display: inline-flex; align-items: center; gap: 8px; margin-top: 10px; color: var(--primary-dark); font-weight: 700; }
.text-link:hover { text-decoration: underline; }
.about-panel { padding: 32px; border-radius: 22px; background: linear-gradient(160deg, #eff6ff, #f0fdfa); border: 1px solid #dbeafe; }
.about-panel h3 { margin: 0 0 18px; color: var(--navy); font-size: 1.2rem; }
.check-list { list-style: none; margin: 0; padding: 0; display: grid; gap: 14px; }
.check-list li { display: flex; align-items: flex-start; gap: 12px; color: #334155; font-size: 0.96rem; }
.check-list span { flex: 0 0 auto; width: 24px; height: 24px; display: grid; place-items: center; border-radius: 50%; background: var(--teal); color: var(--white); font-size: 0.78rem; font-weight: 800; }

/* Contact */
.contact-grid { display: grid; grid-template-columns: minmax(0, 0.95fr) minmax(0, 1.05fr); gap: 60px; align-items: start; }
.contact-copy p { color: var(--muted); font-size: 1.02rem; margin: 0 0 24px; }
.contact-note { padding: 18px 20px; border-left: 4px solid var(--teal); border-radius: 0 14px 14px 0; background: #f0fdfa; display: grid; gap: 4px; }
.contact-note strong { color: var(--navy); }
.contact-note span { color: #475569; font-size: 0.92rem; }
.contact-form { padding: 30px; border-radius: 22px; background: var(--white); border: 1px solid var(--line); box-shadow: var(--shadow-md); }
.field { display: grid; gap: 7px; margin-bottom: 18px; }
.field label { font-size: 0.88rem; font-weight: 700; color: #334155; }
.field input, .field textarea {
  width: 100%; padding: 12px 14px; border: 1px solid #cbd5e1; border-radius: 12px;
  color: var(--navy); background: #ffffff; transition: border-color 0.2s ease, box-shadow 0.2s ease;
}
.field textarea { resize: vertical; min-height: 130px; }
.field input:focus, .field textarea:focus { outline: none; border-color: var(--primary); box-shadow: 0 0 0 4px rgba(37, 99, 235, 0.12); }
.form-status { min-height: 24px; margin: 14px 0 0; font-size: 0.92rem; font-weight: 600; }
.form-status.success { color: #047857; }
.form-status.error { color: #b91c1c; }

/* Footer */
.site-footer { padding: 34px 0; background: var(--navy); color: #cbd5e1; }
.footer-inner { display: flex; align-items: center; justify-content: space-between; gap: 20px; flex-wrap: wrap; }
.footer-brand { display: flex; align-items: center; gap: 12px; }
.footer-brand div { display: grid; line-height: 1.35; }
.footer-brand strong { color: #ffffff; }
.footer-brand span:not(.brand-mark) { color: #94a3b8; font-size: 0.8rem; }
.footer-copy, .footer-meta { margin: 0; font-size: 0.85rem; color: #94a3b8; }

/* Reveal animation hanya aktif jika JavaScript berjalan */
.js-enabled [data-reveal] { opacity: 0; transform: translateY(18px); transition: opacity 0.6s ease, transform 0.6s ease; }
.js-enabled [data-reveal].visible { opacity: 1; transform: translateY(0); }

@media (max-width: 960px) {
  .hero-grid, .about-grid, .contact-grid { grid-template-columns: 1fr; gap: 42px; }
  .hero { padding: 58px 0 72px; }
  .about-grid .about-copy { order: 1; }
  .about-panel { order: 2; }
  .cards-grid { grid-template-columns: 1fr; }
  .hero-card { max-width: 560px; }
}

@media (max-width: 760px) {
  .container { width: min(1120px, calc(100% - 32px)); }
  .section { padding: 70px 0; }
  .nav-toggle { display: block; }
  .nav-menu {
    position: absolute; top: 76px; left: 16px; right: 16px; flex-direction: column; align-items: stretch; gap: 4px;
    padding: 14px; border-radius: 18px; background: var(--white); border: 1px solid var(--line); box-shadow: var(--shadow-md);
    opacity: 0; pointer-events: none; transform: translateY(-8px); transition: opacity 0.2s ease, transform 0.2s ease;
  }
  .nav-menu.open { opacity: 1; pointer-events: auto; transform: translateY(0); }
  .nav-menu a { padding: 11px 12px; border-radius: 10px; }
  .nav-menu a:hover { background: #f1f5f9; }
  .nav-cta { text-align: center; margin-top: 4px; }
  .hero-card-footer { grid-template-columns: 1fr; gap: 8px; }
  .contact-form { padding: 24px 20px; }
  .footer-inner { flex-direction: column; align-items: flex-start; }
}

@media (prefers-reduced-motion: reduce) {
  html { scroll-behavior: auto; }
  *, *::before, *::after { animation: none !important; transition: none !important; }
  .js-enabled [data-reveal] { opacity: 1; transform: none; }
}
`;

const TEMPLATE_APP_JS = `(function () {
  'use strict';

  document.documentElement.classList.add('js-enabled');

  var header = document.getElementById('header');
  var navToggle = document.getElementById('nav-toggle');
  var navMenu = document.getElementById('nav-menu');
  var yearNode = document.getElementById('year');
  var form = document.getElementById('contact-form');
  var submitButton = document.getElementById('submit-button');
  var statusNode = document.getElementById('form-status');

  if (yearNode) {
    yearNode.textContent = String(new Date().getFullYear());
  }

  function closeMenu() {
    if (!navMenu || !navToggle) return;
    navMenu.classList.remove('open');
    navToggle.setAttribute('aria-expanded', 'false');
  }

  if (navToggle && navMenu) {
    navToggle.addEventListener('click', function () {
      var isOpen = navMenu.classList.toggle('open');
      navToggle.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
    });
    navMenu.querySelectorAll('a').forEach(function (link) {
      link.addEventListener('click', closeMenu);
    });
  }

  function onScroll() {
    if (header) header.classList.toggle('scrolled', window.scrollY > 8);
  }
  onScroll();
  window.addEventListener('scroll', onScroll, { passive: true });

  var revealItems = Array.prototype.slice.call(document.querySelectorAll('[data-reveal]'));
  if ('IntersectionObserver' in window && revealItems.length) {
    var observer = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) {
          entry.target.classList.add('visible');
          observer.unobserve(entry.target);
        }
      });
    }, { threshold: 0.12, rootMargin: '0px 0px -40px 0px' });
    revealItems.forEach(function (item) { observer.observe(item); });
  } else {
    revealItems.forEach(function (item) { item.classList.add('visible'); });
  }

  function resolveContactEndpoint() {
    var segments = window.location.pathname.split('/').filter(Boolean);
    if (segments[0] === 'preview' && segments[1]) {
      return '/api/preview/' + encodeURIComponent(segments[1]) + '/contact';
    }
    return '/api/contact';
  }

  function setStatus(message, type) {
    if (!statusNode) return;
    statusNode.textContent = message;
    statusNode.className = 'form-status' + (type ? ' ' + type : '');
  }

  if (form) {
    form.addEventListener('submit', function (event) {
      event.preventDefault();
      var name = form.elements.name.value.trim();
      var email = form.elements.email.value.trim();
      var message = form.elements.message.value.trim();

      if (name.length < 2) { setStatus('Nama minimal 2 karakter.', 'error'); form.elements.name.focus(); return; }
      if (!/^[^\\s@]+@[^\\s@]+\\.[^\\s@]{2,}$/.test(email)) { setStatus('Masukkan alamat email yang valid.', 'error'); form.elements.email.focus(); return; }
      if (message.length < 10) { setStatus('Pesan minimal 10 karakter.', 'error'); form.elements.message.focus(); return; }

      submitButton.disabled = true;
      var originalLabel = submitButton.textContent;
      submitButton.textContent = 'Mengirim...';
      setStatus('', '');

      fetch(resolveContactEndpoint(), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: name, email: email, message: message })
      })
        .then(function (response) {
          return response.json().catch(function () { return {}; }).then(function (data) {
            return { ok: response.ok, data: data };
          });
        })
        .then(function (result) {
          if (!result.ok) {
            throw new Error(result.data && result.data.message ? result.data.message : 'Pesan belum berhasil dikirim.');
          }
          form.reset();
          setStatus('Terima kasih! Pesan Anda sudah terkirim dan akan segera ditindaklanjuti.', 'success');
        })
        .catch(function (error) {
          setStatus(error.message || 'Terjadi kendala saat mengirim pesan. Silakan coba lagi.', 'error');
        })
        .finally(function () {
          submitButton.disabled = false;
          submitButton.textContent = originalLabel;
        });
    });
  }
})();
`;

export function buildBackendServer({ businessName }) {
  const siteNameLiteral = JSON.stringify(businessName);
  return `import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const currentDir = path.dirname(fileURLToPath(import.meta.url));
export const projectRoot = path.resolve(currentDir, '..');
const publicDir = path.join(projectRoot, 'public');
export const SITE_NAME = ${siteNameLiteral};

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
};

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function sendText(res, status, message) {
  res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end(message);
}

function readJsonBody(req, limit = 100000) {
  return new Promise((resolve, reject) => {
    let raw = '';
    let size = 0;
    let settled = false;

    req.on('data', (chunk) => {
      if (settled) return;
      size += chunk.length;
      if (size > limit) {
        settled = true;
        reject(Object.assign(new Error('Payload terlalu besar.'), { status: 413 }));
        return;
      }
      raw += chunk;
    });

    req.on('end', () => {
      if (settled) return;
      if (!raw) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(Object.assign(new Error('Format JSON tidak valid.'), { status: 400 }));
      }
    });

    req.on('error', (error) => {
      if (!settled) {
        settled = true;
        reject(error);
      }
    });
  });
}

async function handleContact(req, res) {
  const body = await readJsonBody(req);
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  const message = typeof body.message === 'string' ? body.message.trim() : '';
  const errors = [];

  if (name.length < 2 || name.length > 100) errors.push('Nama wajib diisi (2-100 karakter).');
  if (!/^[^\\s@]+@[^\\s@]+\\.[^\\s@]{2,}$/.test(email) || email.length > 190) errors.push('Email tidak valid.');
  if (message.length < 10 || message.length > 2000) errors.push('Pesan wajib diisi (10-2000 karakter).');
  if (errors.length) {
    sendJson(res, 422, { success: false, message: errors.join(' '), errors });
    return;
  }

  const dataFile = process.env.CONTACT_DATA_FILE || path.join(projectRoot, 'data', 'messages.json');
  await fs.mkdir(path.dirname(dataFile), { recursive: true });

  let messages = [];
  try {
    const existing = await fs.readFile(dataFile, 'utf8');
    const parsed = JSON.parse(existing);
    if (Array.isArray(parsed)) messages = parsed;
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }

  const entry = { id: randomUUID(), name, email, message, created_at: new Date().toISOString() };
  messages.push(entry);
  await fs.writeFile(dataFile, JSON.stringify(messages, null, 2), 'utf8');

  sendJson(res, 201, {
    success: true,
    message: 'Pesan berhasil dikirim.',
    data: { id: entry.id, created_at: entry.created_at },
  });
}

async function serveStatic(req, res, pathname) {
  let relative;
  try {
    relative = decodeURIComponent(pathname);
  } catch {
    sendText(res, 400, 'Path tidak valid.');
    return;
  }

  if (relative === '/') relative = '/index.html';
  const target = path.resolve(publicDir, '.' + relative);
  if (target !== publicDir && !target.startsWith(publicDir + path.sep)) {
    sendText(res, 400, 'Path tidak valid.');
    return;
  }

  let data;
  try {
    data = await fs.readFile(target);
  } catch (error) {
    if (error.code === 'ENOENT' || error.code === 'EISDIR') {
      sendText(res, 404, 'Halaman tidak ditemukan.');
      return;
    }
    throw error;
  }

  const contentType = MIME_TYPES[path.extname(target).toLowerCase()] || 'application/octet-stream';
  res.writeHead(200, {
    'Content-Type': contentType,
    'Content-Length': data.length,
    'X-Content-Type-Options': 'nosniff',
  });
  if (req.method === 'HEAD') res.end();
  else res.end(data);
}

export function createServer() {
  return http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url || '/', 'http://localhost');

      if (req.method === 'GET' && url.pathname === '/api/health') {
        sendJson(res, 200, { status: 'ok', service: SITE_NAME, timestamp: new Date().toISOString() });
        return;
      }
      if (req.method === 'POST' && url.pathname === '/api/contact') {
        await handleContact(req, res);
        return;
      }
      if (req.method === 'GET' || req.method === 'HEAD') {
        await serveStatic(req, res, url.pathname);
        return;
      }

      sendJson(res, 404, { success: false, message: 'Endpoint tidak ditemukan.' });
    } catch (error) {
      const status = Number.isInteger(error.status) ? error.status : 500;
      if (status >= 500) console.error('[server] Kesalahan:', error);
      if (!res.headersSent) {
        sendJson(res, status, {
          success: false,
          message: status >= 500 ? 'Terjadi kesalahan pada server.' : error.message,
        });
      } else {
        res.end();
      }
    }
  });
}

const isMainModule = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMainModule) {
  const port = Number(process.env.PORT) || 3000;
  createServer().listen(port, () => {
    console.log('Website berjalan di http://localhost:' + port);
  });
}
`;
}

function buildGeneratedTest({ businessName }) {
  const nameLiteral = JSON.stringify(businessName);
  return `import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { createServer, projectRoot } from '../backend/server.js';

test('aset frontend tersedia dan memuat identitas bisnis', async () => {
  const html = await fs.readFile(path.join(projectRoot, 'public', 'index.html'), 'utf8');
  const css = await fs.readFile(path.join(projectRoot, 'public', 'styles.css'), 'utf8');
  const script = await fs.readFile(path.join(projectRoot, 'public', 'app.js'), 'utf8');

  assert.match(html, /<title>/);
  assert.ok(html.includes(${nameLiteral}));
  assert.ok(html.includes('./styles.css'));
  assert.ok(html.includes('./app.js'));
  assert.ok(css.includes('@media'));
  assert.ok(script.includes('contact-form'));
});

test('backend menyajikan website, health check, dan menerima pesan kontak', async (t) => {
  const tempFile = path.join(os.tmpdir(), 'aiwd-contact-' + randomUUID() + '.json');
  process.env.CONTACT_DATA_FILE = tempFile;

  const server = createServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    await fs.rm(tempFile, { force: true });
    delete process.env.CONTACT_DATA_FILE;
  });

  const address = server.address();
  const baseUrl = 'http://127.0.0.1:' + address.port;

  const health = await fetch(baseUrl + '/api/health');
  assert.equal(health.status, 200);
  const healthBody = await health.json();
  assert.equal(healthBody.status, 'ok');

  const home = await fetch(baseUrl + '/');
  assert.equal(home.status, 200);
  const html = await home.text();
  assert.ok(html.includes(${nameLiteral}));

  const valid = await fetch(baseUrl + '/api/contact', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: 'Pengunjung Uji',
      email: 'pengunjung@example.com',
      message: 'Saya ingin mengetahui layanan yang tersedia.',
    }),
  });
  assert.equal(valid.status, 201);
  const validBody = await valid.json();
  assert.equal(validBody.success, true);

  const saved = JSON.parse(await fs.readFile(tempFile, 'utf8'));
  assert.equal(saved.length, 1);
  assert.equal(saved[0].email, 'pengunjung@example.com');

  const invalid = await fetch(baseUrl + '/api/contact', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'A', email: 'bukan-email', message: 'pendek' }),
  });
  assert.equal(invalid.status, 422);

  const missing = await fetch(baseUrl + '/halaman-tidak-ada');
  assert.equal(missing.status, 404);
});
`;
}

function buildSiteSchema({ project, client }) {
  const dbName = project.slug.replace(/-/g, '_');
  const now = new Date().toISOString().slice(0, 10);
  return `-- Schema database website: ${project.name}
-- Dibuat: ${now}
-- Jalankan di MySQL: CREATE DATABASE lalu import file ini.

CREATE DATABASE IF NOT EXISTS \`${dbName}\`
  CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE \`${dbName}\`;

CREATE TABLE IF NOT EXISTS contact_messages (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  name VARCHAR(100) NOT NULL,
  email VARCHAR(190) NOT NULL,
  message TEXT NOT NULL,
  status ENUM('new', 'read', 'replied', 'archived') NOT NULL DEFAULT 'new',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_contact_messages_status (status),
  KEY idx_contact_messages_created (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Catatan: backend bawaan menyimpan pesan ke data/messages.json agar langsung berjalan
-- tanpa dependency. Tabel di atas siap dipakai jika website dikembangkan ke MySQL.
`;
}

function buildReadme({ project, client, businessName }) {
  return `# ${project.name}

Website profil dan kontak untuk ${businessName}.

- Client: ${client.name || client.business_name || client.wa_phone}
- Slug proyek: ${project.slug}

## Menjalankan website

    npm start

Lalu buka http://localhost:3000

## Menjalankan test

    npm test

## Struktur

- public/index.html — halaman utama
- public/styles.css — tampilan responsif
- public/app.js — menu mobile, animasi, dan formulir kontak
- backend/server.js — server HTTP Node.js (tanpa dependency eksternal)
- backend/server.js menyediakan GET /api/health dan POST /api/contact
- database/schema.sql — schema database MySQL untuk website
- tests/project.test.js — pengujian frontend dan backend

## Penyimpanan pesan kontak

Pesan dari formulir disimpan di data/messages.json. Lokasi dapat diubah lewat environment variable CONTACT_DATA_FILE.

## Deployment

Lihat deploy/DEPLOYMENT.md untuk langkah deployment. Deployment production memerlukan persetujuan admin.
`;
}

function buildSchemaSql(project) {
  const dbName = project.slug.replace(/-/g, '_');
  return `CREATE DATABASE IF NOT EXISTS \`${dbName}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE \`${dbName}\`;

CREATE TABLE IF NOT EXISTS contact_messages (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  name VARCHAR(100) NOT NULL,
  email VARCHAR(190) NOT NULL,
  message TEXT NOT NULL,
  status ENUM('new', 'read', 'replied', 'archived') NOT NULL DEFAULT 'new',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_contact_messages_status (status),
  KEY idx_contact_messages_created (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
`;
}

export function buildTemplateFiles({ project, client }) {
  const appType = detectLocalAppType(project);
  // Permintaan berupa aplikasi tabungan/penghitung uang harian dibuatkan aplikasi fungsional, bukan landing page profil.
  if (appType === 'savings_tracker') {
    return buildSavingsTrackerFiles({ project, client });
  }

  const businessName = String(project.name || client?.business_name || 'Bisnis Anda').trim();
  const backendSource = buildBackendServer({ businessName });

  if (appType !== 'company_profile') {
    const variantFiles = buildVariantFiles({ appType, project, client, backendSource });
    if (variantFiles) return variantFiles;
  }

  const tagline = 'Solusi digital yang mudah diakses dan profesional.';
  const description =
    String(project.description || '').trim() ||
    `Website resmi ${businessName} yang menyajikan informasi layanan dan saluran komunikasi langsung bagi pelanggan.`;
  const aboutText = String(project.requirements || project.description || '').trim();
  const html = buildHtml({
    businessName,
    tagline,
    description,
    aboutText,
    slug: project.slug,
    yearTarget: new Date().getFullYear(),
  });

  return {
    'package.json': `${JSON.stringify(
      {
        name: project.slug,
        version: '1.0.0',
        private: true,
        description,
        type: 'module',
        scripts: {
          start: 'node backend/server.js',
          test: 'node --test',
        },
        engines: { node: '>=20.0.0' },
      },
      null,
      2,
    )}\n`,
    'README.md': buildReadme({ project, client, businessName }),
    'public/index.html': html,
    'public/styles.css': TEMPLATE_STYLES,
    'public/app.js': TEMPLATE_APP_JS,
    'backend/server.js': backendSource,
    'database/schema.sql': buildSiteSchema({ project, client }),
    'tests/project.test.js': buildGeneratedTest({ businessName }),
  };
}

export async function buildLocalWebsite({ project, client, executeTool }) {
  const plan = analyzeLocalProject(project);
  const files = buildTemplateFiles({ project, client });
  const qualityGate = runLocalQualityGate(files, { appType: plan.appType });

  if (!qualityGate.passed) {
    const failed = qualityGate.checks
      .filter((check) => check.status === 'fail')
      .map((check) => `${check.label} (${check.detail})`)
      .join('; ');
    throw new Error(`Quality gate lokal gagal sebelum file ditulis: ${failed}`);
  }

  const written = [];

  for (const [filePath, content] of Object.entries(files)) {
    const result = await executeTool('write_project_file', {
      file_path: filePath,
      content,
      description: `Dibuat oleh generator lokal (${plan.label}).`,
    });
    if (result?.error) {
      throw new Error(`Gagal menulis ${filePath}: ${result.error}`);
    }
    written.push(filePath);
  }

  let testResult = await executeTool('run_project_tests', {});
  if (testResult?.error) {
    testResult = {
      passed: false,
      exitCode: null,
      tests: 0,
      passedCount: 0,
      failedCount: 0,
      stdout: '',
      stderr: testResult.error,
    };
  }

  const appType = plan.appType;
  const qualityNote = `Quality gate lokal lulus (${qualityGate.passedCount}/${qualityGate.total} cek).`;
  const baseSummary =
    appType === 'savings_tracker'
      ? `Aplikasi tabungan harian "${project.name}" dibuat dengan generator lokal: catat uang masuk & pengeluaran, saldo otomatis, riwayat lengkap dengan tanggal dan tujuan, backend Node.js, schema database MySQL, dan pengujian otomatis.`
      : appType === 'company_profile'
        ? `Website "${project.name}" dibuat dengan generator lokal: frontend responsif, backend Node.js, ` +
          'schema database MySQL, dan pengujian otomatis.'
        : `${plan.label} "${project.name}" dibuat dengan generator lokal: ${plan.features.slice(0, 4).join(', ')}, ` +
          'backend Node.js, schema database MySQL, dan pengujian otomatis.';
  const summary = `${baseSummary} ${qualityNote}`;

  return {
    mode: 'local',
    appType,
    plan,
    qualityGate,
    summary,
    files: written,
    testResult,
  };
}
