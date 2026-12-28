# Neu-Rechnung'da gizlilik

[Deutsch](PRIVACY.md) · [English](PRIVACY.en.md) · **Türkçe**

28 Aralık 2026 tarihlidir, Neu-Rechnung 0.3.0 ve sonrası için geçerlidir. Metinler arasında fark olursa Almancası geçerlidir.

## Kısaca

- **Verileriniz kendi bilgisayarınızda kalır.** Yapımcı Ubden bu verileri almaz ve göremez.
- Kullanıcı hesabı, kullanım takibi ve reklam yoktur. Veriler satılmaz, kimseye aktarılmaz.
- Program kendiliğinden yalnızca GitHub'a yeni sürüm olup olmadığını sorar. Bunu kapatabilirsiniz. Microsoft Store sürümü oraya sormaz, güncellemelerini Windows getirir.
- Diğer bütün bağlantılar ancak siz kurarsanız oluşur ve istediğiniz zaman kesilir.

## Kim sorumlu

Program sizin bilgisayarınızda çalışır. Bu yüzden müşterilerinizin, tedarikçilerinizin ve çalışanlarınızın verilerinden işletmeniz sorumludur (GDPR madde 4, bent 7). Ubden'in bu verilere erişimi yoktur ve onları işlemez.

Bulut deposu gibi bir hizmet bağlarsanız o hizmetin koşulları ve gizlilik metni geçerli olur. Sözleşmeyi siz yaparsınız.

## Program hangi verileri neden saklar

| Veri | Neden |
|---|---|
| İşletmeniz: ad, adres, vergi numaraları, banka hesapları, logo | Faturalarda ve vergi raporlarında yer alır |
| Müşteri ve tedarikçiler: ad, adres, ilgili kişi, e-posta, telefon, vergi numaraları, banka bilgisi, notlar | Fatura, teklif ve ihtar yazıp göndermek |
| Belgeler, ödemeler, ihtarlar, ekler | Muhasebe ve yasal saklama |
| Gelen faturalar, giderler, fiş fotoğrafları | Kontrol etmek, ödemek, saklamak |
| Yüklediğiniz hesap özetleri: tarih, tutar, ad, IBAN, açıklama | Ödemeleri faturalarla eşleştirmek |
| Online mağaza siparişleri: ad, adres, e-posta, telefon, ürünler, ödeme türü | Faturalarını kesmek |
| Çalışma süreleri: kişi, tarih, iş, süre | Müşteriye faturalamak |
| Kasa: fişler, tutarlar, TSE imzaları | Nakit satışlar için yasal kayıt |
| Kart ödemeleri: tutar, kart türü, işlem numarası ve cihazın bildirdiği kısaltılmış kart numarası | Ödemeyi faturayla eşleştirmek |
| Gönderilen e-postalar: alıcı, konu, zaman, eklerin adları | Neyin ne zaman gönderildiğini göstermek |
| Değişiklik kaydı, 0.5.0 sürümünden itibaren firma, müşteri, ürün, şablon ve ayarların her değişiklikten önceki ve sonraki hâliyle. Parolalar burada hiçbir zaman yer almaz. | Değişiklikleri izlenebilir kılmak ve muhasebeye yapılan müdahaleyi belli etmek |
| Verfahrensdokumentation: sorumlu kişi, erişimi olan diğer kişiler, mali müşavir | İşleyişi vergi dairesine anlatmak |
| Bağladığınız hizmetlerin parolaları ve anahtarları | O hizmetlerde oturum açmak |

Bu verilerden hangilerinin oluşacağı kullandığınız modüllere bağlıdır.

## Veriler nerede durur ve nasıl korunur

| Sistem | Klasör |
|---|---|
| Windows | `%APPDATA%\Neu-Rechnung\Daten` |
| Windows, Microsoft Store sürümü | `%USERPROFILE%\Neu-Rechnung\Daten` |
| macOS | `~/Library/Application Support/Neu-Rechnung/Daten` |
| Linux | `~/.config/Neu-Rechnung/Daten` |

- Programı daha önce Store dışından kullandıysanız Store sürümü ilk açılışta verilerinizi kendi klasörüne kopyalar. Bundan sonra iki sürüm de bu klasörle çalışır. Önceki klasör, siz silene kadar kopya olarak kalır.
- Parolaları ve anahtarları işletim sistemi şifreler. Yalnızca bu bilgisayarda geçerlidirler.
- **Veritabanının kendisi şifreli değildir.** Bilgisayardaki kullanıcı hesabınızı açabilen herkes okuyabilir. Bu yüzden BitLocker, FileVault veya LUKS gibi bir disk şifrelemesi açın.
- İnternet bağlantıları her zaman şifrelidir ve karşı tarafın sertifikası denetlenir.
- Kendi ağınızdaki kart cihazları ve Epson TSE'ler programla şifresiz konuşur. Program tam kart numarasını veya kart şifresini hiçbir zaman istemez.
- Teknik hata iletileri aynı klasördeki `fehler.log` dosyasında durur. Bu dosya hiçbir yere gönderilmez.
- Yanındaki `stand.json` dosyasında yalnızca son kaydın numarası, kontrol özeti ve zamanı bulunur. Program, eski bir veritabanının konulduğunu buradan anlar.

## Veriler bilgisayarınızdan ne zaman çıkar

Siz bir şey yapmadan:

| Bağlantı | Ne aktarılır | Kapatma |
|---|---|---|
| GitHub'da **güncelleme sorgusu**, açılıştan kısa süre sonra ve ardından günde iki kez | Kimlik bilgisi veya veriniz gitmez. GitHub, her web sitesi gibi IP adresinizi görür. Program yeni sürümü oradan indirir, macOS'ta yalnızca haber verir. Microsoft Store sürümü bu bağlantıyı kurmaz. | Ayarlar → Hakkında |

Microsoft Store'da indirme ve güncelleme için Microsoft'un gizlilik bildirimi geçerlidir. Microsoft bize bununla ilgili toplu rakamlar gösterir, örneğin kurulum ve çökme sayıları. Faturalarınız ve müşterileriniz bunların arasında yoktur.

Yalnızca siz kurar veya başlatırsanız:

| Bağlantı | Ne aktarılır | Kapatma |
|---|---|---|
| Sağlayıcınız üzerinden **e-posta gönderme** | Alıcılar, metin ve ekler. Mağaza siparişlerinin faturaları, o mağazada bu seçenek açık olduğu sürece kesilir kesilmez müşteriye gider. | Ayarlar → E-posta |
| **Faturaları posta kutusundan alma** | Program sizin bilgilerinizle oturum açar ve yalnızca okur. PDF veya XML ekli e-postaları indirir; bunlardan faturayı, göndereni ve ileti kimliğini saklar. | Ayarlar → E-posta |
| **Buluta yedekleme**, günde bir kez | Verileriniz, önce bilgisayarınızda AES-256 ile şifrelenir. Sağlayıcı yalnızca boyutu ve zamanı görür. Anahtar yalnızca sizdedir. | Ayarlar → Yedekleme |
| **Klasöre yedekleme**, günde bir kez | Seçtiğiniz klasöre **şifresiz** bir kopya. Klasör ağdaysa veya eşitleniyorsa kopya da oraya gider. | Ayarlar → Yedekleme |
| **fiskaly bulut TSE** | Kasanın kimliği, vergi oranına göre tutarlar, nakit olup olmadığı, işlemin başlangıcı ve bitişi. Ürün ve müşteri adı gitmez. | Ayarlar → Cihazlar |
| **SumUp kart cihazı** | Tutar ve rastgele bir kimlik. Kartı cihaz okur ve SumUp ile kendisi konuşur. | Ayarlar → Cihazlar |
| **Shopify, Gambio, xt:Commerce, modified, osCommerce** | Program açıkken yaklaşık 15 dakikada bir siparişleri alır. Mağazada hiçbir şeyi değiştirmez. xt:Commerce, modified ve osCommerce için sunucunuzda bir dosya durur, bağlantıyı kestikten sonra onu oradan silin. | Ayarlar → Online mağazalar |
| **Amazon** | Program siparişleri ve iadeleri alır. Bu seçenek açık olduğu sürece faturanızı sipariş ve fatura numarasıyla PDF olarak yükler. | Ayarlar → Online mağazalar |
| **Cihaz arama** | Düğmeye bastığınızda program kendi ağınızdaki cihazlara sorar. Dışarıya bir şey gitmez. | Yalnızca siz basınca |

Program vergi dairesine, DATEV'e ve bankalara hiçbir şey göndermez. Sizin ileteceğiniz veya yükleyeceğiniz dosyalar oluşturur. ELSTER gibi bağlantılar tarayıcınızda açılır. Desteğe yazarsanız program, içinde yalnızca program sürümü ve işletim sistemi yazan bir e-posta hazırlar. Göndermeden önce onu görürsünüz.

## Saklama ve silme

- **Kesilen belgeler, ödemeler ve gelen faturalar programda silinemez.** Alman yasalarına göre faturalar sekiz yıl ([§ 14b UStG](https://www.gesetze-im-internet.de/ustg_1980/__14b.html)), defterler ve kayıtlar on yıl ([§ 147 AO](https://www.gesetze-im-internet.de/ao_1977/__147.html)) saklanır. Süre dolunca program kendiliğinden bir şey silmez.
- Taslakları, faturalanmamış süre ve ölçümleri ve eşleştirilmemiş hesap özetlerini silebilirsiniz. Süre ve ölçüm silindiğinde eski içerik değişiklik kaydında kalır.
- **Belgesi olmayan müşterileri** müşteri penceresindeki “Sil” düğmesiyle silersiniz. Değişiklik kaydında yalnızca iç numara kalır, bilgilerin geçmişi de silinir. Silinen tekrarlayan faturaların tarih ve fiyatları ile silinen süre ve ölçümlerin içeriği bunun dışındadır. Müşteriye bağlı taslak, tekrarlayan fatura, çalışma süresi veya metraj varsa önce onları silin. **Belgesi olan müşteriler** yalnızca listeden kalkar, bilgileri saklanmaya devam eder. 0.5.0 sürümünden itibaren bilgilerin önceki hâlleri de saklanır. 0.3.0 sürümünde silme henüz yoktur: orada bilgilerin üzerine yazıp kaydedin, sonra müşteriyi listeden kaldırın.
- Atlanan ve iptal edilen mağaza siparişlerinde ad, adres, e-posta ve telefon 30 gün sonra silinir. Mağaza bağlantısını keserseniz belgesi olmayan bütün siparişler hemen silinir.
- Verfahrensdokumentation belgesinin her sürümü ve kapatılmış ayların kayıtları saklanmaya devam eder.
- Yeni sürüm veritabanını dönüştürürse eski hâli 30 gün `Vor dem Update` klasöründe kalır.
- Yedek klasöründe son 14 kopya durur. Bulutta en yeni beş yedek, ayrıca 14 gün boyunca günde bir ve on iki ay boyunca ayda bir yedek kalır. Programda sildiğiniz veriler bu süre boyunca yedeklerde bulunur. Bir yedeği geri yüklediğinizde program önceki durumu `backups` klasörüne koyar. Bu kopya siz silene kadar kalır.
- **Programı kaldırmak verilerinizi silmez.** Her şeyi silmek için programı kaldırdıktan sonra yukarıdaki tabloda geçen `Neu-Rechnung` klasörünü (önceki sürümden Store'a geçtiyseniz ikisini de), yedeklerinizi ve bulut sağlayıcınızdaki dosyaları silin. Önce saklama sürelerini düşünün.

## Verisi saklanan kişilerin hakları

Bir işletmenin Neu-Rechnung'da kendisi hakkında ne sakladığını öğrenmek, bunları düzelttirmek veya sildirmek isteyen kişi o işletmeye başvurur. Bu veriler Ubden'de bulunmaz, Ubden bu konuda bilgi veremez. İşletme verileri programda bulur ve bütün belgeleri ZIP arşivi olarak dışa aktarabilir.

## Tarayıcıdaki demo

[Demo](https://ubden.github.io/neu-rechnung/?lang=tr) tümüyle tarayıcınızda çalışır ve uydurma verilerle açılır. Yazdıklarınız hiçbir yere yüklenmez, sayfayı kapatınca silinir. Demo çerez kullanmaz. Sayfa GitHub Pages'ta durur. Sayfayı açtığınızda GitHub IP adresinizi işler, ayrıntılar [GitHub'ın gizlilik metninde](https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement).

## Sorular ve değişiklikler

[support@ubden.com](mailto:support@ubden.com) adresine yazın. Lütfen gerçek fatura veya müşteri verisi göndermeyin. ubden.com sitesinin [kendi gizlilik metni](https://www.ubden.com/privacy-notice?lang=tr) vardır.

Bir şey değişirse burada yazar. [Dosyanın geçmişi](https://github.com/ubden/neu-rechnung/commits/main/PRIVACY.tr.md) her sürümünü gösterir. Kaynak kod açık olduğu için buradaki her bilgi denetlenebilir.
