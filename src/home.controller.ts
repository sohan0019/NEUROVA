import { Controller, Get, Header } from '@nestjs/common';

@Controller()
export class HomeController {
  @Get()
  @Header('Content-Type', 'text/html; charset=utf-8')
  welcome(): string {
    return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="theme-color" content="#0b1012">
  <title>Night Watch | Bank Event Decision API</title>
  <style>
    :root { color-scheme: dark; --bg:#0b1012; --panel:#11191b; --line:#263437; --text:#edf4ef; --muted:#9eaeaa; --mint:#8df0c0; --gold:#f3ca82; }
    * { box-sizing:border-box; }
    body { margin:0; background:radial-gradient(ellipse at 78% 4%,#18302c 0,transparent 34%),var(--bg); color:var(--text); font:16px/1.6 Inter,ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif; }
    a { color:inherit; }
    .wrap { width:min(1040px,calc(100% - 40px)); margin:0 auto; }
    header { height:76px; display:flex; align-items:center; justify-content:space-between; border-bottom:1px solid #ffffff12; }
    .brand { display:flex; gap:12px; align-items:center; text-decoration:none; font-weight:700; letter-spacing:.02em; }
    .mark { display:grid; place-items:center; width:34px; height:34px; border:1px solid #598577; border-radius:11px; color:var(--mint); font-size:17px; }
    .tag { color:var(--muted); font:12px ui-monospace,SFMono-Regular,Consolas,monospace; text-transform:uppercase; letter-spacing:.12em; }
    main { padding:76px 0 48px; }
    .eyebrow { color:var(--mint); font:12px ui-monospace,SFMono-Regular,Consolas,monospace; text-transform:uppercase; letter-spacing:.16em; }
    h1 { max-width:760px; margin:15px 0 18px; font-size:clamp(42px,7vw,76px); line-height:1.02; letter-spacing:-.055em; }
    .lead { max-width:660px; color:#bac8c2; font-size:18px; }
    .actions { display:flex; flex-wrap:wrap; gap:12px; margin:30px 0 55px; }
    .button { display:inline-flex; align-items:center; gap:9px; padding:11px 16px; border:1px solid #40544f; border-radius:8px; text-decoration:none; font-weight:650; }
    .primary { background:var(--mint); color:#0a1712; border-color:var(--mint); }
    .button:hover { transform:translateY(-1px); }
    .grid { display:grid; grid-template-columns:repeat(3,1fr); gap:14px; }
    .card { min-height:175px; padding:22px; border:1px solid var(--line); border-radius:12px; background:linear-gradient(145deg,#141e20,#101719); }
    .card-label { color:var(--muted); font:12px ui-monospace,SFMono-Regular,Consolas,monospace; text-transform:uppercase; letter-spacing:.1em; }
    .route { margin:14px 0 8px; color:var(--mint); font:600 20px ui-monospace,SFMono-Regular,Consolas,monospace; }
    .card p { margin:0; color:var(--muted); font-size:14px; }
    .demo { display:grid; grid-template-columns:1fr 1fr; gap:28px; align-items:center; margin-top:58px; padding:28px; border:1px solid var(--line); border-radius:14px; background:#101719cc; }
    h2 { margin:0 0 10px; font-size:23px; letter-spacing:-.02em; }
    .demo p { margin:0; color:var(--muted); }
    ol { display:grid; gap:10px; margin:0; padding-left:22px; color:#d2ded8; }
    li::marker { color:var(--gold); font-weight:700; }
    .status { display:inline-flex; align-items:center; gap:8px; color:var(--muted); font-size:13px; }
    .dot { width:8px; height:8px; border-radius:50%; background:#798582; }
    .dot.ok { background:var(--mint); box-shadow:0 0 12px #8df0c080; }
    .dot.bad { background:#ff8b7e; }
    footer { padding:25px 0 38px; border-top:1px solid #ffffff12; color:var(--muted); font-size:13px; }
    @media(max-width:720px) { main{padding-top:52px}.grid{grid-template-columns:1fr}.card{min-height:0}.demo{grid-template-columns:1fr;padding:22px}.tag{display:none} }
  </style>
</head>
<body>
  <div class="wrap">
    <header>
      <a class="brand" href="/" aria-label="Night Watch home"><span class="mark" aria-hidden="true">N</span><span>Night Watch</span></a>
      <span class="tag">Bank event decision API</span>
      <span class="status" role="status" aria-live="polite"><span id="health-dot" class="dot"></span><span id="health-label">Checking service…</span></span>
    </header>
    <main>
      <div class="eyebrow">Risk decisions, event by event</div>
      <h1>See the signal.<br>Understand the decision.</h1>
      <p class="lead">Night Watch evaluates banking events against a session’s active rules and returns a clear decision, reason codes, matched rules, and relevant facts.</p>
      <div class="actions">
        <a class="button primary" href="/health">Open live health check <span aria-hidden="true">↗</span></a>
        <a class="button" href="#api">Explore the API <span aria-hidden="true">↓</span></a>
      </div>

      <section id="api" class="grid" aria-label="API endpoints">
        <article class="card"><div class="card-label">Service status</div><div class="route">GET /health</div><p>Returns a small JSON response so you can confirm the service is reachable.</p></article>
        <article class="card"><div class="card-label">Event decision</div><div class="route">POST /decide</div><p>Send one event as JSON. The response contains the outcome and its explanation.</p></article>
        <article class="card"><div class="card-label">Session flow</div><div class="route">seq → seq</div><p>Start with SESSION_START, then post events using increasing sequence numbers.</p></article>
      </section>

      <section class="demo" aria-labelledby="demo-title">
        <div><div class="eyebrow">A quick demo</div><h2 id="demo-title">Follow one session</h2><p>Use Postman or another API client with this service’s public URL.</p></div>
        <ol><li>Send a SESSION_START event to <code>/decide</code>.</li><li>Post the session’s banking events in sequence.</li><li>Inspect <code>decision</code>, <code>reason_codes</code>, <code>matched_rules</code>, and <code>facts</code>.</li></ol>
      </section>
    </main>
    <footer>Night Watch · NestJS API · For event-by-event risk decision demos</footer>
  </div>
  <script>
    const dot = document.getElementById('health-dot');
    const label = document.getElementById('health-label');
    fetch('/health', { cache: 'no-store' }).then(response => {
      if (!response.ok) throw new Error('unavailable');
      return response.json();
    }).then(body => {
      if (body.status !== 'ok') throw new Error('unhealthy');
      dot.classList.add('ok'); label.textContent = 'Service online';
    }).catch(() => {
      dot.classList.add('bad'); label.textContent = 'Health check unavailable';
    });
  </script>
</body>
</html>`;
  }
}
