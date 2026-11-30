// Berber Randevu — bulut yedeği (Supabase). Arayüzden bağımsızdır; fetch ve depo dışarıdan verilir, Node ile test edilir.
// Buradaki anahtar "publishable" anahtardır: tarayıcıda durması içindir. Veriyi koruyan, tablodaki satır güvenliği
// kurallarıdır (herkes yalnızca kendi satırını okur ve yazar). Gizli (secret / service_role) anahtar buraya ASLA yazılmaz.
(function (g) {
  const BR = g.BR || (g.BR = {});
  BR.BULUT = { adres: 'https://ofygyyobmevsnxunpsmp.supabase.co', anahtar: 'sb_publishable_jZa2B2hKUcfyERGtzbs8Fw_cI46GV_F' };

  const MESAJ = {
    ag: 'İnternete ulaşılamadı. Bağlantıyı kontrol edip yeniden deneyin.',
    kimlik: 'E-posta ya da şifre yanlış.',
    onaysiz: 'E-posta adresi henüz onaylanmamış. Gelen kutunuzdaki onay bağlantısına dokunun.',
    kayitli: 'Bu e-posta ile zaten bir hesap var. “Giriş yap”ı deneyin.',
    zayif: 'Şifre çok kısa ya da çok kolay. En az 6 karakter yazın.',
    sik: 'Çok sık denendi. Birkaç dakika bekleyip yeniden deneyin.',
    oturum: 'Oturum kapanmış. Yedeğin sürmesi için yeniden giriş yapın.',
    eposta: 'E-posta adresi geçerli görünmüyor.',
    'eposta-kapali': 'Bu adrese e-posta gönderilemiyor. Uygulamayı kuran kişiye haber verin.',
    sunucu: 'Bulut şu an yanıt vermiyor. Biraz sonra yeniden deneyin.',
  };
  BR.bulutMesaj = kod => MESAJ[kod] || MESAJ.sunucu;

  const SUNUCU_KODU = {
    invalid_credentials: 'kimlik', email_not_confirmed: 'onaysiz', user_already_exists: 'kayitli', email_exists: 'kayitli',
    weak_password: 'zayif', over_request_rate_limit: 'sik', over_email_send_rate_limit: 'sik',
    email_address_invalid: 'eposta', validation_failed: 'eposta', email_address_not_authorized: 'eposta-kapali',
  };
  const hata = kod => { const e = new Error(BR.bulutMesaj(kod)); e.kod = kod; return e; };

  // E-postadaki bağlantıdan dönüldüğünde adresin "#…" kısmı: şifre sıfırlama, hesap onayı ya da süresi geçmiş bağlantı.
  BR.bulutAdres = kisim => {
    const p = new URLSearchParams(String(kisim || '').replace(/^#/, ''));
    if (p.get('error') || p.get('error_code')) return { tur: 'hata' };
    if (!p.get('access_token')) return null;
    return p.get('type') === 'recovery' ? { tur: 'sifre', jeton: p.get('access_token') } : { tur: 'onay' };
  };

  // Buluta giden kopya: örnek kayıtlar gönderilmez.
  BR.bulutYuku = veri => (veri.ayar.ornek && BR.ornekleriSil ? BR.ornekleriSil(veri) : veri);
  const kendiSayisi = v => v.randevular.length + (v.giderler || []).length + (v.sabitGiderler || []).length;
  // Veritabanı alan sırasını korumaz; karşılaştırma için alanlar sıralanır.
  const sirali = o => Array.isArray(o) ? o.map(sirali) : o && typeof o === 'object' ? Object.keys(o).sort().reduce((y, k) => { y[k] = sirali(o[k]); return y; }, {}) : o;
  // Girişten sonra ne yapılacağı. bulut: {veri, guncelleme} ya da null (bulutta henüz kayıt yok).
  BR.bulutKarar = (yerel, bulut) => {
    const y = BR.bulutYuku(yerel);
    if (!bulut) return 'yaz';
    const b = BR.dogrula ? BR.dogrula(bulut.veri) : bulut.veri;
    if (!b) return 'yaz'; // buluttaki okunamıyorsa telefondaki esas alınır
    const ys = kendiSayisi(y), bs = kendiSayisi(b);
    if (!ys && !bs) return 'ayni';
    if (!bs) return 'yaz';
    if (!ys) return 'yukle';
    return JSON.stringify(sirali(y)) === JSON.stringify(sirali(b)) ? 'ayni' : 'sor';
  };

  // depo: { oku() → nesne|null, yaz(nesne|null) }. Saklanan: { oturum, bilinen } (+ arayüzün kendi notları).
  BR.bulutKur = ({ adres, anahtar, fetch, depo, simdi }) => {
    const durum = () => depo.oku() || {};
    const sakla = degisen => depo.yaz(Object.assign(durum(), degisen));
    const eposta = e => String(e || '').trim().toLowerCase();

    async function istek(yontem, yol, govde, jeton, ek) {
      const basliklar = Object.assign({ apikey: anahtar, 'Content-Type': 'application/json' }, jeton ? { Authorization: 'Bearer ' + jeton } : {}, ek || {});
      let yanit;
      try { yanit = await fetch(adres + yol, { method: yontem, headers: basliklar, body: govde === undefined ? undefined : JSON.stringify(govde) }); }
      catch (e) { throw hata('ag'); }
      let g = null;
      try { const yazi = await yanit.text(); g = yazi ? JSON.parse(yazi) : null; } catch (e) { /* gövde yok ya da JSON değil */ }
      return { d: yanit.status, tamam: yanit.ok, g };
    }
    const sunucuHatasi = y => hata(y.d === 429 ? 'sik' : SUNUCU_KODU[y.g && (y.g.error_code || y.g.code)] || 'sunucu');
    const oturumKoy = g => sakla({ oturum: { access_token: g.access_token, refresh_token: g.refresh_token, expires_at: g.expires_at, user: { id: g.user.id, email: g.user.email } } });

    let yenileme = null; // aynı anda tek yenileme: yenileme jetonu tek kullanımlıktır
    function yenile() {
      if (!yenileme) yenileme = (async () => {
        const o = durum().oturum;
        if (!o) throw hata('oturum');
        const y = await istek('POST', '/auth/v1/token?grant_type=refresh_token', { refresh_token: o.refresh_token });
        if (y.tamam && y.g && y.g.access_token) return oturumKoy(y.g);
        if (y.d >= 400 && y.d < 500 && y.d !== 429) { sakla({ oturum: null }); throw hata('oturum'); }
        throw sunucuHatasi(y);
      })().finally(() => { yenileme = null; });
      return yenileme;
    }
    // Oturumla yapılan istek: jeton bitmek üzereyse önce yenilenir; sunucu 401 derse bir kez yenilenip yeniden denenir.
    async function oturumla(yontem, yol, govde, ek) {
      if (!durum().oturum) throw hata('oturum');
      if ((durum().oturum.expires_at || 0) * 1000 - simdi() < 60000) await yenile();
      let y = await istek(yontem, yol, govde, durum().oturum.access_token, ek);
      if (y.d === 401) { await yenile(); y = await istek(yontem, yol, govde, durum().oturum.access_token, ek); }
      return y;
    }
    const kimlik = () => durum().oturum.user.id;

    return {
      oturum() { const o = durum().oturum; return o ? { id: o.user.id, eposta: o.user.email } : null; },
      not(degisen) { if (degisen) sakla(degisen); return durum(); },
      async girisYap(e, sifre) {
        const y = await istek('POST', '/auth/v1/token?grant_type=password', { email: eposta(e), password: sifre });
        if (!y.tamam || !y.g || !y.g.access_token) throw sunucuHatasi(y);
        depo.yaz(null); oturumKoy(y.g); // başka hesaptan kalan "bilinen sürüm" taşınmasın
      },
      async hesapAc(e, sifre, donus) {
        const y = await istek('POST', '/auth/v1/signup?redirect_to=' + encodeURIComponent(donus || ''), { email: eposta(e), password: sifre });
        if (!y.tamam || !y.g) throw sunucuHatasi(y);
        if (y.g.access_token) { depo.yaz(null); oturumKoy(y.g); return 'girildi'; }
        // Onay açıkken kayıtlı bir adres için sunucu bilerek sahte bir kullanıcı döner (kimlik listesi boş).
        if (Array.isArray(y.g.identities) && !y.g.identities.length) throw hata('kayitli');
        return 'onay-bekliyor';
      },
      async sifreIste(e, donus) {
        const y = await istek('POST', '/auth/v1/recover?redirect_to=' + encodeURIComponent(donus || ''), { email: eposta(e) });
        if (!y.tamam) throw sunucuHatasi(y);
      },
      async sifreDegistir(jeton, sifre) {
        const y = await istek('PUT', '/auth/v1/user', { password: sifre }, jeton);
        if (y.d === 401 || y.d === 403) throw hata('oturum');
        if (!y.tamam) throw sunucuHatasi(y);
      },
      async cikis() {
        const o = durum().oturum;
        depo.yaz(null);
        if (o) { try { await istek('POST', '/auth/v1/logout?scope=local', undefined, o.access_token); } catch (e) { /* telefonda oturum zaten kapandı */ } }
      },
      // Buluttaki kayıt: { veri, guncelleme } ya da null.
      async oku() {
        if (!durum().oturum) throw hata('oturum');
        const y = await oturumla('GET', '/rest/v1/yedekler?select=veri,guncelleme&kullanici=eq.' + kimlik());
        if (!y.tamam || !Array.isArray(y.g)) throw sunucuHatasi(y);
        return y.g[0] || null;
      },
      // Buluttaki kayıt bu telefona yüklendiğinde: sonraki yazımlar o sürümün üstüne yapılır.
      kabul(guncelleme) { sakla({ bilinen: guncelleme }); },
      // 'tamam' ya da 'cakisma' (bulut, bu telefonun bildiği sürümden farklı: üstüne yazılmadı).
      async yaz(veri, zorla) {
        if (!durum().oturum) throw hata('oturum');
        const bilinen = durum().bilinen, zaman = new Date(simdi()).toISOString(), don = { Prefer: 'return=representation' };
        let y;
        if (zorla) y = await oturumla('POST', '/rest/v1/yedekler?select=guncelleme&on_conflict=kullanici', { kullanici: kimlik(), veri, guncelleme: zaman }, { Prefer: 'resolution=merge-duplicates,return=representation' });
        else if (bilinen) y = await oturumla('PATCH', '/rest/v1/yedekler?select=guncelleme&kullanici=eq.' + kimlik() + '&guncelleme=eq.' + encodeURIComponent(bilinen), { veri, guncelleme: zaman }, don);
        else y = await oturumla('POST', '/rest/v1/yedekler?select=guncelleme', { kullanici: kimlik(), veri, guncelleme: zaman }, don);
        if (y.d === 409) return 'cakisma';
        if (!y.tamam || !Array.isArray(y.g)) throw sunucuHatasi(y);
        if (!y.g.length) return 'cakisma';
        sakla({ bilinen: y.g[0].guncelleme });
        return 'tamam';
      },
    };
  };

  if (typeof module !== 'undefined') module.exports = BR;
})(globalThis);
