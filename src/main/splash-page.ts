import { getLanguage, t } from '@shared/i18n'
/**
 * Inhalt des Startfensters (wie bei DaVinci Resolve, im Veyra-Look): links Name, Version und
 * Ladestand, rechts ein schräg gestelltes Vorschaubild mit kleiner Timeline. Reines HTML/CSS ohne
 * Netz und ohne Skripte von außen – der Hauptprozess setzt den Ladestand über setStatus().
 */
/** font = Dateiname der Oberflächen-Schrift Inter neben der Seite (Basis-Adresse des Fensters), sonst Windows-Schrift */
export function splashHtml(name: string, version: string, font?: string): string {
  const esc = (s: string): string => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)
  return `<!doctype html>
<html lang="${getLanguage()}"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; font-src file:">
<title>${esc(name)}</title>
<style>
${font ? `@font-face{font-family:'Inter';src:url('${encodeURI(font)}') format('truetype');font-weight:100 900;font-display:block}` : ''}
html,body{margin:0;height:100%;background:transparent;overflow:hidden;font-family:'Inter','Segoe UI Variable Text','Segoe UI',system-ui,sans-serif;font-optical-sizing:auto;color:#f5f7fb;user-select:none;-webkit-font-smoothing:antialiased}
body{-webkit-app-region:drag}
@keyframes win{from{opacity:0;transform:scale(.96)}to{opacity:1;transform:none}}
@keyframes hero{from{opacity:0;transform:translateX(90px) rotateY(-38deg) rotateX(8deg)}to{opacity:1;transform:rotateY(-16deg) rotateX(5deg)}}
@keyframes float{0%,100%{translate:0 0}50%{translate:0 -6px}}
@keyframes bar{from{opacity:0;transform:translateX(-30px)}to{opacity:1;transform:none}}
@keyframes sweep{from{left:4%}to{left:94%}}
@keyframes word{from{opacity:0;letter-spacing:.5em;filter:blur(10px)}to{opacity:1;letter-spacing:-.02em;filter:blur(0)}}
@keyframes fade{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:none}}
@keyframes load{from{transform:scaleX(0)}to{transform:scaleX(.92)}}
@keyframes sheen{from{transform:translateX(-120%) skewX(-20deg)}to{transform:translateX(260%) skewX(-20deg)}}
@keyframes breathe{0%,100%{opacity:.7}50%{opacity:1}}
.win{position:absolute;inset:0;border-radius:16px;overflow:hidden;background:linear-gradient(120deg,#070a12 0%,#08101f 45%,#0c1a38 100%);border:1px solid rgba(255,255,255,.09);box-sizing:border-box;animation:win .7s cubic-bezier(.2,.8,.2,1) both}
.glow{position:absolute;right:-120px;top:-160px;width:760px;height:760px;border-radius:50%;background:radial-gradient(closest-side,rgba(10,132,255,.3),rgba(40,60,200,.1) 55%,rgba(0,0,0,0) 100%);animation:breathe 5s ease-in-out infinite}
.stage{position:absolute;right:56px;top:58px;width:470px;perspective:1300px}
.tilt{transform-style:preserve-3d;animation:hero 1.4s .2s cubic-bezier(.2,.8,.2,1) both}
.stack{display:flex;flex-direction:column;gap:12px;animation:float 6s 1.8s ease-in-out infinite}
.shot{position:relative;height:252px;border-radius:12px;overflow:hidden;border:1px solid rgba(255,255,255,.14);box-shadow:0 30px 80px rgba(0,0,0,.6),0 0 60px rgba(10,132,255,.18);background:linear-gradient(180deg,#4f8ad6 0%,#9fc8f0 64%)}
.shot i{position:absolute;display:block}
.tl{position:relative;height:92px;box-sizing:border-box;padding:10px 12px;border-radius:12px;background:rgba(11,15,26,.92);border:1px solid rgba(255,255,255,.1);box-shadow:0 20px 50px rgba(0,0,0,.5);display:flex;flex-direction:column;gap:6px}
.lane{position:relative}
.lane b{position:absolute;top:0;height:100%;border-radius:5px;box-sizing:border-box;animation:bar .6s cubic-bezier(.2,.8,.2,1) both}
.v{background:linear-gradient(180deg,#2457b8,#1a3a7a);border:1px solid #3f78e0}
.c{background:#5a4413;border:1px solid #b88a2c}
.t{background:#2f3a8a;border:1px solid #4b5cf0}
.m{background:#0d3f3c;border:1px solid #1f8a7f}
.ph{position:absolute;top:4px;bottom:4px;width:2px;background:#ff4d6d;box-shadow:0 0 10px rgba(255,77,109,.8);animation:sweep 4.5s 1.6s cubic-bezier(.45,0,.55,1) infinite alternate both}
.shade{position:absolute;inset:0;background:linear-gradient(90deg,#070a12 0%,rgba(7,10,18,.92) 34%,rgba(7,10,18,0) 60%)}
.icon{position:absolute;right:22px;top:20px;width:34px;height:34px;animation:fade .8s .8s ease both}
.left{position:absolute;left:52px;top:0;bottom:0;width:400px;display:flex;flex-direction:column;justify-content:space-between;padding:112px 0 36px;box-sizing:border-box}
h1{margin:0;font-family:'Inter','Segoe UI Variable Display','Segoe UI',system-ui,sans-serif;font-size:68px;line-height:1;font-weight:600;letter-spacing:-.02em;animation:word 1.2s .35s cubic-bezier(.2,.8,.2,1) both}
.ver{font-size:26px;font-weight:300;color:#9aa2b5;letter-spacing:.06em;animation:fade .9s .9s ease both}
.bottom{display:flex;flex-direction:column;gap:12px;animation:fade .8s .7s ease both}
#status{font-size:11px;font-weight:600;letter-spacing:.14em;text-transform:uppercase;color:#d4d9e4;transition:opacity .2s}
.track{width:240px;height:2px;border-radius:2px;background:rgba(255,255,255,.08);overflow:hidden}
#bar{height:100%;transform-origin:left;background:#0a84ff;box-shadow:0 0 10px #0a84ff;animation:load 2.4s .7s cubic-bezier(.45,0,.2,1) both;transition:transform .35s cubic-bezier(.2,.8,.2,1)}
#bar.done{animation:none;transform:scaleX(1)}
.fine{margin:6px 0 0;max-width:380px;font-size:10px;line-height:1.55;color:#7a829a}
</style></head>
<body>
<div class="win">
  <div class="glow"></div>
  <div class="stage"><div class="tilt"><div class="stack">
    <div class="shot">
      <i style="right:16%;top:14%;width:34px;height:34px;background:#fff6c8;box-shadow:0 0 40px rgba(255,240,180,.9)"></i>
      <i style="left:0;right:0;bottom:0;height:32%;background:linear-gradient(180deg,#5c9a3c 0 14%,#7a5534 14% 100%)"></i>
      <i style="left:9%;bottom:32%;width:62px;height:62px;background:linear-gradient(180deg,#5c9a3c 0 22%,#7a5534 22% 100%)"></i>
      <i style="left:70%;bottom:32%;width:40px;height:40px;background:linear-gradient(180deg,#5c9a3c 0 22%,#7a5534 22% 100%)"></i>
      <i style="left:47%;bottom:32%;width:30px;height:70px;background:#2b2f3a;border-radius:4px 4px 0 0"></i>
      <i style="left:calc(47% - 4px);bottom:calc(32% + 70px);width:38px;height:36px;background:#c79a6b;border-radius:4px"></i>
      <i style="top:0;bottom:0;left:0;width:30%;background:linear-gradient(90deg,rgba(255,255,255,0),rgba(255,255,255,.22),rgba(255,255,255,0));animation:sheen 2.4s 1.8s ease-in-out both"></i>
    </div>
    <div class="tl">
      <div class="lane" style="height:18px"><b class="c" style="left:6%;width:22%;animation-delay:1.25s"></b><b class="c" style="left:30%;width:26%;animation-delay:1.35s"></b></div>
      <div class="lane" style="height:22px"><b class="v" style="left:0;width:46%;animation-delay:1s"></b><b class="v" style="left:46.6%;width:34%;animation-delay:1.1s"></b><b class="t" style="left:81.2%;width:18%;animation-delay:1.2s"></b></div>
      <div class="lane" style="height:18px"><b class="m" style="left:0;width:74%;animation-delay:1.45s"></b></div>
      <div class="ph"></div>
    </div>
  </div></div></div>
  <div class="shade"></div>
  <svg class="icon" viewBox="0 0 1024 1024"><rect x="64" y="64" width="896" height="896" rx="210" fill="#0d1426"/><rect x="196" y="300" width="420" height="120" rx="36" fill="#0a84ff"/><rect x="400" y="452" width="428" height="120" rx="36" fill="#6ac4ff"/><rect x="246" y="604" width="360" height="120" rx="36" fill="#4b5cf0"/><path d="M644 236 V800" stroke="#ff4d6d" stroke-width="40" stroke-linecap="round"/></svg>
  <div class="left">
    <div style="display:flex;flex-direction:column;gap:4px">
      <h1>${esc(name)}</h1>
      <span class="ver">${esc(version)}</span>
    </div>
    <div class="bottom">
      <span id="status">${esc(t('Wird gestartet …'))}</span>
      <div class="track"><div id="bar"></div></div>
      <p class="fine">${esc(t('Kostenlos, für den eigenen Gebrauch. Enthält FFmpeg (GPL-3.0), ONNX Runtime und whisper.cpp (MIT) sowie DirectML (Microsoft). Die Lizenzen liegen im Programmordner unter {path}.', { path: 'resources\\licenses' }))}</p>
    </div>
  </div>
</div>
<script>
function setStatus(text, done) {
  document.getElementById('status').textContent = text
  if (done) document.getElementById('bar').classList.add('done')
}
</script>
</body></html>`
}
