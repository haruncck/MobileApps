// Testlerin ortak girişi: üretim dosyalarını yükler, kısa doğrulama adları verir.
const assert = require('node:assert/strict');
const KLASOR = process.env.BERBER_KLASOR || 'berber'; // denenecek kopya: berber ya da berber-deneme
const BR = require('../../../' + KLASOR + '/hesap.js');
for (const dosya of ['ornek.js', 'ses.js', 'bulut.js']) { try { require('../../../' + KLASOR + '/' + dosya); } catch (e) { if (e.code !== 'MODULE_NOT_FOUND') throw e; } }
module.exports = { BR, test: require('node:test').test, eq: assert.equal, deepEq: assert.deepEqual, ok: assert.ok };
