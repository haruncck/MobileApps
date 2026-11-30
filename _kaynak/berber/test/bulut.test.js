// Bulut yedeği: Supabase uçlarıyla konuşan katman sahte bir fetch ile denenir (gerçek ağa çıkılmaz).
const { BR, test, eq, deepEq, ok } = require('./yardim.js');

const ADRES = 'https://ornek.supabase.co', ANAHTAR = 'sb_publishable_test';
const OTURUM = { access_token: 'jeton1', refresh_token: 'yenile1', expires_at: 2000, user: { id: 'kul-1', email: 'berber@ornek.com' } };
// yanitlar: sırayla verilecek yanıtlar ({d: durum, g: gövde} ya da atılacak hata)
function kur(yanitlar, kayit, saniye) {
  const istekler = [], depo = { v: kayit === undefined ? null : kayit };
  const sahte = async (url, s) => {
    istekler.push({ url, yontem: s.method, basliklar: s.headers, govde: s.body ? JSON.parse(s.body) : undefined });
    const y = yanitlar.shift();
    if (!y) throw new Error('beklenmeyen istek: ' + url);
    if (y instanceof Error) throw y;
    return { ok: y.d >= 200 && y.d < 300, status: y.d, text: async () => (y.g === undefined ? '' : JSON.stringify(y.g)) };
  };
  const b = BR.bulutKur({ adres: ADRES, anahtar: ANAHTAR, fetch: sahte, depo: { oku: () => depo.v, yaz: v => { depo.v = v; } }, simdi: () => (saniye || 1000) * 1000 });
  return { b, istekler, depo };
}
const kod = async soz => { try { await soz; } catch (e) { return e.kod; } return 'hata yok'; };

test('giriş: oturum saklanır, e-posta küçük harfe çevrilir', async () => {
  const { b, istekler, depo } = kur([{ d: 200, g: OTURUM }]);
  eq(b.oturum(), null);
  await b.girisYap(' Berber@Ornek.com ', 'gizli123');
  eq(istekler[0].url, ADRES + '/auth/v1/token?grant_type=password');
  deepEq(istekler[0].govde, { email: 'berber@ornek.com', password: 'gizli123' });
  eq(istekler[0].basliklar.apikey, ANAHTAR);
  deepEq(b.oturum(), { id: 'kul-1', eposta: 'berber@ornek.com' });
  eq(depo.v.oturum.refresh_token, 'yenile1');
});
test('giriş: yanlış şifre, onaysız e-posta, ağ yok, sık deneme ayrı kodlarla döner', async () => {
  eq(await kod(kur([{ d: 400, g: { error_code: 'invalid_credentials' } }]).b.girisYap('a@b.co', 'x')), 'kimlik');
  eq(await kod(kur([{ d: 400, g: { error_code: 'email_not_confirmed' } }]).b.girisYap('a@b.co', 'x')), 'onaysiz');
  eq(await kod(kur([new TypeError('Failed to fetch')]).b.girisYap('a@b.co', 'x')), 'ag');
  eq(await kod(kur([{ d: 429, g: { error_code: 'over_request_rate_limit' } }]).b.girisYap('a@b.co', 'x')), 'sik');
  eq(await kod(kur([{ d: 500, g: {} }]).b.girisYap('a@b.co', 'x')), 'sunucu');
});
test('hesap aç: onay kapalıysa hemen girilir, açıksa onay beklenir', async () => {
  const a = kur([{ d: 200, g: OTURUM }]);
  eq(await a.b.hesapAc('berber@ornek.com', 'gizli123', 'https://x/berber/'), 'girildi');
  eq(a.istekler[0].url, ADRES + '/auth/v1/signup?redirect_to=' + encodeURIComponent('https://x/berber/'));
  ok(a.b.oturum());
  const c = kur([{ d: 200, g: { id: 'kul-2', email: 'a@b.co', identities: [{}] } }]);
  eq(await c.b.hesapAc('a@b.co', 'gizli123', 'https://x/'), 'onay-bekliyor');
  eq(c.b.oturum(), null);
});
test('hesap aç: kayıtlı e-posta, zayıf şifre, yetkisiz e-posta', async () => {
  eq(await kod(kur([{ d: 200, g: { id: 'x', email: 'a@b.co', identities: [] } }]).b.hesapAc('a@b.co', 'gizli123', '')), 'kayitli');
  eq(await kod(kur([{ d: 422, g: { error_code: 'user_already_exists' } }]).b.hesapAc('a@b.co', 'gizli123', '')), 'kayitli');
  eq(await kod(kur([{ d: 422, g: { error_code: 'weak_password' } }]).b.hesapAc('a@b.co', '1', '')), 'zayif');
  eq(await kod(kur([{ d: 400, g: { error_code: 'email_address_not_authorized' } }]).b.hesapAc('a@b.co', 'gizli123', '')), 'eposta-kapali');
  eq(await kod(kur([{ d: 429, g: { error_code: 'over_email_send_rate_limit' } }]).b.hesapAc('a@b.co', 'gizli123', '')), 'sik');
});
test('oku: kendi satırını getirir; satır yoksa null', async () => {
  const a = kur([{ d: 200, g: [{ veri: { ayar: {} }, guncelleme: '2026-11-30T10:00:00+00:00' }] }], { oturum: OTURUM });
  deepEq(await a.b.oku(), { veri: { ayar: {} }, guncelleme: '2026-11-30T10:00:00+00:00' });
  eq(a.istekler[0].url, ADRES + '/rest/v1/yedekler?select=veri,guncelleme&kullanici=eq.kul-1');
  eq(a.istekler[0].basliklar.Authorization, 'Bearer jeton1');
  eq(await kur([{ d: 200, g: [] }], { oturum: OTURUM }).b.oku(), null);
  eq(await kod(kur([], null).b.oku()), 'oturum');
});
test('yaz: ilk yazım satır ekler ve dönen zamanı hatırlar', async () => {
  const { b, istekler, depo } = kur([{ d: 201, g: [{ guncelleme: 'Z1' }] }], { oturum: OTURUM });
  eq(await b.yaz({ a: 1 }), 'tamam');
  eq(istekler[0].yontem, 'POST');
  eq(istekler[0].url, ADRES + '/rest/v1/yedekler?select=guncelleme');
  eq(istekler[0].govde.kullanici, 'kul-1'); deepEq(istekler[0].govde.veri, { a: 1 });
  eq(istekler[0].govde.guncelleme, new Date(1000 * 1000).toISOString());
  eq(depo.v.bilinen, 'Z1');
});
test('yaz: sonraki yazım yalnızca bilinen sürümün üstüne yazar', async () => {
  const { b, istekler, depo } = kur([{ d: 200, g: [{ guncelleme: 'Z2' }] }], { oturum: OTURUM, bilinen: '2026-11-30T10:00:00+00:00' });
  eq(await b.yaz({ a: 2 }), 'tamam');
  eq(istekler[0].yontem, 'PATCH');
  eq(istekler[0].url, ADRES + '/rest/v1/yedekler?select=guncelleme&kullanici=eq.kul-1&guncelleme=eq.' + encodeURIComponent('2026-11-30T10:00:00+00:00'));
  eq(depo.v.bilinen, 'Z2');
});
test('yaz: bulut başka yerden değiştiyse üstüne yazmaz', async () => {
  const a = kur([{ d: 200, g: [] }], { oturum: OTURUM, bilinen: 'Z1' });
  eq(await a.b.yaz({ a: 3 }), 'cakisma');
  eq(a.depo.v.bilinen, 'Z1');
  const c = kur([{ d: 409, g: { code: '23505' } }], { oturum: OTURUM }); // satır başka telefondan zaten açılmış
  eq(await c.b.yaz({ a: 3 }), 'cakisma');
});
test('yaz: zorla denirse buluttakinin yerine geçer', async () => {
  const { b, istekler, depo } = kur([{ d: 200, g: [{ guncelleme: 'Z9' }] }], { oturum: OTURUM, bilinen: 'Z1' });
  eq(await b.yaz({ a: 4 }, true), 'tamam');
  eq(istekler[0].url, ADRES + '/rest/v1/yedekler?select=guncelleme&on_conflict=kullanici');
  ok(istekler[0].basliklar.Prefer.includes('resolution=merge-duplicates'));
  eq(depo.v.bilinen, 'Z9');
});
test('jeton: süresi dolmak üzereyse önce yenilenir', async () => {
  const yeni = Object.assign({}, OTURUM, { access_token: 'jeton2', refresh_token: 'yenile2', expires_at: 9000 });
  const { b, istekler, depo } = kur([{ d: 200, g: yeni }, { d: 200, g: [] }], { oturum: OTURUM, bilinen: 'Z1' }, 1990);
  await b.oku();
  eq(istekler[0].url, ADRES + '/auth/v1/token?grant_type=refresh_token');
  deepEq(istekler[0].govde, { refresh_token: 'yenile1' });
  eq(istekler[1].basliklar.Authorization, 'Bearer jeton2');
  eq(depo.v.oturum.refresh_token, 'yenile2'); eq(depo.v.bilinen, 'Z1');
});
test('jeton: sunucu 401 derse bir kez yenileyip yeniden dener', async () => {
  const yeni = Object.assign({}, OTURUM, { access_token: 'jeton2' });
  const { b, istekler } = kur([{ d: 401, g: {} }, { d: 200, g: yeni }, { d: 200, g: [] }], { oturum: OTURUM });
  eq(await b.oku(), null);
  eq(istekler.length, 3); eq(istekler[2].basliklar.Authorization, 'Bearer jeton2');
});
test('jeton: yenileme reddedilirse oturum kapanır; ağ yoksa kapanmaz', async () => {
  const a = kur([{ d: 400, g: { error_code: 'refresh_token_not_found' } }], { oturum: OTURUM, bilinen: 'Z1' }, 1990);
  eq(await kod(a.b.oku()), 'oturum'); eq(a.b.oturum(), null);
  const c = kur([new TypeError('ağ yok')], { oturum: OTURUM }, 1990);
  eq(await kod(c.b.oku()), 'ag'); ok(c.b.oturum());
});
test('çıkış: oturum ve bilinen sürüm silinir, sunucuya ulaşılamasa da', async () => {
  const { b, depo } = kur([new TypeError('ağ yok')], { oturum: OTURUM, bilinen: 'Z1' });
  await b.cikis();
  eq(b.oturum(), null); eq(depo.v, null);
});
test('şifre: sıfırlama istenir, bağlantıdaki jetonla değiştirilir', async () => {
  const { b, istekler } = kur([{ d: 200, g: {} }, { d: 200, g: { id: 'kul-1' } }]);
  await b.sifreIste('A@b.co', 'https://x/berber/');
  eq(istekler[0].url, ADRES + '/auth/v1/recover?redirect_to=' + encodeURIComponent('https://x/berber/'));
  deepEq(istekler[0].govde, { email: 'a@b.co' });
  await b.sifreDegistir('jetonX', 'yenigizli');
  eq(istekler[1].yontem, 'PUT'); eq(istekler[1].url, ADRES + '/auth/v1/user');
  eq(istekler[1].basliklar.Authorization, 'Bearer jetonX'); deepEq(istekler[1].govde, { password: 'yenigizli' });
});
test('adres: e-postadaki bağlantıdan dönüş çözülür', () => {
  deepEq(BR.bulutAdres('#access_token=abc&refresh_token=r&type=recovery'), { tur: 'sifre', jeton: 'abc' });
  deepEq(BR.bulutAdres('#access_token=abc&type=signup'), { tur: 'onay' });
  deepEq(BR.bulutAdres('#error=access_denied&error_code=otp_expired&error_description=x'), { tur: 'hata' });
  eq(BR.bulutAdres(''), null); eq(BR.bulutAdres('#baska'), null);
});

const dolu = n => { const v = BR.varsayilanVeri(); for (let i = 0; i < n; i++) v.randevular.push({ id: 'r' + i, tarih: '2026-11-01', saat: '10:00', sure: 30, ad: 'A', tel: '', islemId: 'sac', islemAd: 'Saç', fiyat: null, durum: 'bekliyor', not: '' }); return v; };
test('yük: örnek kayıtlar buluta gitmez', () => {
  const v = BR.ornekVeri('2026-11-21'); v.randevular.push(dolu(1).randevular[0]);
  const y = BR.bulutYuku(v);
  eq(y.randevular.length, 1); eq(y.ayar.ornek, false); eq(y.giderler.length, 0);
  const kendi = dolu(2); eq(BR.bulutYuku(kendi), kendi);
});
test('karar: bulut boşsa yaz, telefon boşsa yükle, ikisi doluysa sor', () => {
  eq(BR.bulutKarar(dolu(3), null), 'yaz');
  eq(BR.bulutKarar(BR.ornekVeri('2026-11-21'), { veri: dolu(3), guncelleme: 'Z' }), 'yukle');
  eq(BR.bulutKarar(dolu(0), { veri: dolu(3), guncelleme: 'Z' }), 'yukle');
  eq(BR.bulutKarar(dolu(3), { veri: dolu(5), guncelleme: 'Z' }), 'sor');
  eq(BR.bulutKarar(dolu(3), { veri: dolu(0), guncelleme: 'Z' }), 'yaz');   // bulutta boş defter: telefondaki yazılır
  eq(BR.bulutKarar(dolu(0), { veri: dolu(0), guncelleme: 'Z' }), 'ayni');
});
test('karar: aynı kayıtlar alan sırası farklı gelse de aynı sayılır', () => {
  const v = dolu(2), ters = JSON.parse(JSON.stringify(v));
  const cevir = o => Array.isArray(o) ? o.map(cevir) : o && typeof o === 'object' ? Object.fromEntries(Object.keys(o).reverse().map(k => [k, cevir(o[k])])) : o;
  eq(BR.bulutKarar(v, { veri: cevir(ters), guncelleme: 'Z' }), 'ayni');
});
test('mesaj: her hata kodunun Türkçe açıklaması var', () => {
  for (const k of ['ag', 'kimlik', 'onaysiz', 'kayitli', 'zayif', 'sik', 'oturum', 'eposta', 'eposta-kapali', 'sunucu']) ok(BR.bulutMesaj(k).length > 10, k);
  eq(BR.bulutMesaj('bilinmeyen'), BR.bulutMesaj('sunucu'));
});
