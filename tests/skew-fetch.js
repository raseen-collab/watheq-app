/* إعادة المحاولة في طبقة fetch عند «JWT issued at future».
   npx esbuild lib/skew-fetch.ts --bundle --format=cjs --platform=node --alias:@=. --outfile=/tmp/b/skew-fetch.js */
const { fetchWithSkewRetry } = require("/tmp/b/skew-fetch.js");
let fails = 0;
const eq = (n, g, w) => { g = JSON.stringify(g); w = JSON.stringify(w); if (g !== w) { fails++; console.log(`❌ ${n}\n   نتج: ${g}\n   المتوقع: ${w}`); } else console.log(`✓ ${n}`); };
const bad = () => new Response(JSON.stringify({ code: "PGRST303", message: "JWT issued at future" }), { status: 401 });
const ok = () => new Response("[1]", { status: 200 });
const mk = (seq) => { const calls = []; const f = async (i, o) => { calls.push(o); return seq[Math.min(calls.length - 1, seq.length - 1)](); }; return { f, calls }; };
(async () => {
  let m = mk([ok]); let r = await fetchWithSkewRetry(m.f, "u", { method: "GET" }, [1, 1, 1]);
  eq("النجاح: طلب واحد بلا signal مضاف", [m.calls.length, r.status, "signal" in m.calls[0]], [1, 200, false]);
  m = mk([bad, ok]); r = await fetchWithSkewRetry(m.f, "u", { method: "POST", body: "x" }, [1, 1, 1]);
  eq("رفض واحد: الثاني ينجح ومعه signal والجسم نفسه", [m.calls.length, r.status, !!m.calls[1].signal, m.calls[1].body, await r.text()], [2, 200, true, "x", "[1]"]);
  m = mk([bad]); r = await fetchWithSkewRetry(m.f, "u", {}, [1, 1, 1]);
  eq("رفض دائم: يعود الخطأ مقروءًا", [m.calls.length, r.status, (await r.json()).message], [4, 401, "JWT issued at future"]);
  m = mk([() => new Response('{"message":"JWT expired"}', { status: 401 })]); r = await fetchWithSkewRetry(m.f, "u", {}, [1, 1, 1]);
  eq("جلسة منتهية: لا إعادة", [m.calls.length, (await r.json()).message], [1, "JWT expired"]);
  m = mk([() => new Response("no", { status: 403 })]); await fetchWithSkewRetry(m.f, "u", {}, [1]);
  eq("رفض صلاحية: لا إعادة", m.calls.length, 1);
  const own = new AbortController().signal; m = mk([bad, ok]); await fetchWithSkewRetry(m.f, "u", { signal: own }, [1]);
  eq("signal المستدعي يبقى", m.calls[1].signal === own, true);
  console.log(fails ? `\n❌ ${fails} فشل` : "\n✅ سليم"); process.exit(fails ? 1 : 0);
})();
