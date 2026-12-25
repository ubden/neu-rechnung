# Neu-Rechnung

[Deutsch](README.md) | **Türkçe** | [English](README.en.md)

[![Tests](https://github.com/ubden/neu-rechnung/actions/workflows/test.yml/badge.svg)](https://github.com/ubden/neu-rechnung/actions/workflows/test.yml) [![Version](https://img.shields.io/github/v/release/ubden/neu-rechnung)](https://github.com/ubden/neu-rechnung/releases/latest)

Almanya için e-fatura kesme, doğrulama, gönderme ve alma programı. Ücretsiz, açık kaynak ve kendi bilgisayarınızda çalışır; hesap açmak gerekmez. Arayüz Almanca; ayarlardan İngilizce ve Türkçe seçilebilir.

![Fatura yazılırken PDF sağda oluşur](docs/images/tr-editor.png)

## Neler yapar

- **E-fatura keser:** ZUGFeRD (içinde veri taşıyan PDF) veya XRechnung (CII ve UBL). Her e-fatura kesilmeden önce resmi kurallarla doğrulanır. Hatalı e-fatura kesilemez.
- **E-fatura doğrular:** XML veya PDF dosyasını pencereye sürükleyin. Rapor biçim hatasını, kural ihlalini ve içerik hatasını ayrı gösterir.
- **Fatura alır:** dosyadan, kaydedilmiş e-postadan veya doğrudan posta kutunuzdan (IMAP). Posta kutusu yalnızca okunur, hiçbir ileti silinmez.
- **E-postayla gönderir:** kendi posta sunucunuz (SMTP) üzerinden.
- **Şablonlar:** logo, banka bilgisi ve GiroCode içeren beş hazır tasarım. Canlı önizlemeli düzenleyiciyle kendi şablonunuzu da yapabilirsiniz.
- **Tekliften faturaya:** isteğe bağlı kalemli teklif, sipariş onayı (Auftragsbestätigung), kısmi teslimi de bilen irsaliye (Lieferschein) ve toplu fatura. Ne kadar teslim edilecek ve faturalanacak kaldığını program hesaplar.
- **Açık alacak takibi, ödeme ihtarı (Mahnung) ve tekrarlayan faturalar.**
- **Banka:** internet bankacılığından indirdiğiniz hesap özetini (CAMT, MT940, CSV veya Excel) pencereye sürükleyin. Program ödemelere uygun faturayı önerir; Skonto, kısmi ödeme ve toplu havaleyi de tanır, tekrar edenleri öğrenir.
- **Giderler:** fişi fotoğraf, PDF veya e-fatura olarak bırakın. PDF ve e-faturadan satıcıyı, tutarı, tarihi ve KDV'yi program okur; fotoğrafta genellikle üç alan doldurursunuz.
- **Gelir ve gider özeti (EÜR):** Anlage EÜR formunun satırlarına göre; amortisman, %70 temsil yemeği ve kilometre gideri dahil. Mali müşavir için PDF ve CSV olarak alınır.
- **Hızlı satış:** ürünü okutun veya dokunun, kartla, GiroCode ile ya da faturayla satın. Belge A4 veya 80 ve 58 mm fiş olarak basılır, iade birkaç tıkla biter.
- **Kart cihazı ve para çekmecesi:** Ayarlar, Cihazlar altında bir kez bağlanır. Tutar kart cihazına kendiliğinden gider, ödeme geçince belge hazırdır; iade, iptal ve açık faturalarda da böyledir. Bağlantı koparsa program ödemenin geçip geçmediğini cihaza sorar. Çekmece nakitte kendiliğinden açılır.
- **Nakit kasa** (siz açana kadar kapalıdır): banknota dokunun, para üstü ekranda. Her işlem bir TSE ile imzalanır: Epson’un USB belleği ya da microSD kartı veya fiskaly’nin bulut TSE’si. Fişte QR kod bulunur. Bozuk para, nakit gider, gün sonu, vergi dairesine bildirim bilgileri, TSE verileriyle DSFinV-K 2.4 dışa aktarması ve DATEV için kasa defteri de içindedir. Koşullar [Sınırlar](#sınırlar) bölümünde.
- **Online mağazalar** (siz açana kadar kapalıdır): Shopify ve Amazon siparişleri kendiliğinden gelir. Tek tıkla hazır olan bütün faturalar kesilir, müşteriye e-postayla gider ya da Amazon’daki müşteri hesabına yüklenir. İadelerden iade faturası oluşur. Program belirsiz durumda tahmin yürütmez, nedenini yazıp size gösterir. Diğer AB ülkelerine satışta varış ülkesinin vergi oranı kullanılır, OSS bildirimi için rakamlar hazırdır. Amazon için kayıt olmadan da çalışır, Seller Central raporu yeterlidir.
- **Stok:** satış ve irsaliye stoktan düşer, tedarikçinin e-faturası isterseniz stoğa ekler. El okuyucusuyla sayım, azalan ürün uyarısı ve değeriyle birlikte envanter listesi vardır.
- **Etiketler:** barkodlu, birim fiyatlı (Grundpreis) ve depozitolu fiyat etiketleri; yaygın A4 kâğıtları ve etiket yazıcıları hazır gelir. Yarım kalan kâğıtta program boş yerden devam eder. Kendi tasarımınızı fareyle yaparsınız.
- **Çalışma süresi:** “8-12, 13-16:30” yazın ya da sayacı başlatın. Müşteri, iş ve saat ücreti son kullanımdan hazır gelir. Açık süreler birkaç tıkla süre dökümü ekli faturaya dönüşür, isterseniz önce müşteriye imzalatacağınız sayfayı basarsınız.
- **Metraj (Aufmaß):** odayı bir kez ölçün; duvar, tavan, zemin ve çevreyi program hesaplar. “3,20 x 2,50 - 0,8” gibi hesapları da anlar. Kalemler ve fiyatlar tekliften veya siparişten gelir. Fatura ölçülen miktara göre, hakediş veya kesin hesap olarak da kesilir ve metraj sayfası eklenir.
- **Özel müşteriler için işçilik tutarı** (§ 35a EStG): payı biliniyorsa program faturaya kendisi yazar.
- **Birden çok firma:** her birinin veritabanı, numaraları ve yedeği ayrıdır.
- **Eski programdan geçiş:** müşteri ve ürünleri CSV veya Excel dosyasından alır, sütunları kendisi tanır.
- **Modüller:** ihtiyaç duymadığınız özelliği kapatırsınız, menüden kaybolur.
- **Her belgede iç not ve ek dosya,** gönderirken CC ve BCC, kendi dosya adı düzeniniz.
- **İsterseniz buluta yedek:** şifreli ve her gün. Hetzner, IONOS, OVHcloud, AWS ve Wasabi hazır gelir; OneDrive, Dropbox, Nextcloud veya iCloud klasörünüz varsa o da olur.
- **DATEV dışa aktarma** (SKR03 ve SKR04 için Buchungsstapel) ve bütün belgelerin ZIP arşivi.

![Açık alacaklar ve ciro özeti](docs/images/tr-home.png)

![Hesap hareketleri ve program önerileri](docs/images/tr-banka.png)

![Etiket tasarımı ve A4 kâğıdın önizlemesi](docs/images/tr-etiket.png)

![Çalışma süreleri, sayaç ve faturalanmamış tutar](docs/images/tr-sure.png)

## Kurulum

1. [Releases](https://github.com/ubden/neu-rechnung/releases/latest) sayfasından sisteminize uygun dosyayı indirin: Windows `.exe`, macOS `.dmg`, Linux `.AppImage`.
2. Windows'ta dosyaya çift tıklayın: program soru sormadan, yönetici yetkisi istemeden kurulur ve kendiliğinden açılır.
3. İlk açılışta firma bilgilerinizi, vergi numaranızı ve banka bilgilerinizi girin. Ardından ilk faturanızı kesebilirsiniz.

Java, Docker veya ayrı bir veritabanı kurmanız gerekmez. Güncellemede ve kaldırmada faturalarınız silinmez; Windows'ta `%APPDATA%\Neu-Rechnung` klasöründe durur.

**Güncellemeler kendiliğinden gelir.** Program GitHub’a bakar, yeni sürümü arka planda indirir ve siz programdan çıkınca kurar. Beklemek istemezseniz sol alttaki “Şimdi yeniden başlat” düğmesine basın. Ayarlar → Hakkında bölümünden kapatabilirsiniz. macOS’ta program yalnızca yeni sürümü haber verir, çünkü Apple kendi kendine kurulum için satın alınmış bir sertifika ister.

> Kurulum dosyaları henüz satın alınmış bir sertifikayla imzalı değil. Bu yüzden Windows "Bilgisayarınız Windows tarafından korundu" uyarısı verir (Ek bilgi → Yine de çalıştır). macOS'ta Sistem Ayarları → Gizlilik ve Güvenlik bölümünden izin vermeniz gerekir. Her sürümde, indirdiğiniz dosyayı karşılaştırabileceğiniz bir `SHA256SUMS.txt` bulunur.

## Belge türleri

| Belge | Kod (BT-3) |
|---|---|
| Rechnung (fatura), Kleinbetrags-, Sammel- ve Dauerrechnung | 380 |
| Abschlags-, Anzahlungs- ve Teilrechnung (ara ve ön ödeme) | 326, inşaatta 875 |
| Teilschlussrechnung (inşaat) | 876 |
| Schlussrechnung (kesin hesap, ara ödemeler düşülür) | 380, inşaatta 877 |
| Stornorechnung (iptal), Rechnungskorrektur (düzeltme) | 384 |
| İade (kaufmännische Gutschrift) | 381 |
| § 14 Abs. 2 UStG'ye göre Gutschrift | 389 |
| Angebot (teklif), Auftragsbestätigung (sipariş onayı), Lieferschein (irsaliye), Proforma, Mahnung (ihtar) | fatura değil, yalnızca PDF |

Vergi durumları: %19, %7, %0 (§ 12 Abs. 3), küçük işletme (§ 19), verginin alıcıda olması (§ 13b), AB içi teslim, ihracat, § 4 muafiyetleri, fark vergilendirmesi (§ 25a), seyahat hizmeti (§ 25), AB üçgen işlemi (§ 25b). Yasanın istediği Almanca ibareleri program kendisi ekler.

![Gelen e-faturada içerik hatası uyarısı](docs/images/tr-pruefung.png)

## Doğrulama nasıl çalışır

KoSIT'in XRechnung 3.0.2 için resmi kuralları (31.08.2026 sürümü), EN 16931 kuralları 1.3.16 ve XML şemaları kullanılır. Hepsi kendi bilgisayarınızda çalışır.

25.12.2026 itibarıyla:

- Bütün belge türlerini ve vergi durumlarını kapsayan 108 örnek faturanın 108'i [resmi KoSIT doğrulayıcısından](https://github.com/itplr-kosit/validator) da geçti.
- Resmi XRechnung test paketinde yanlış alarm yok.
- 9 örnek PDF'in 9'u veraPDF'te PDF/A-3b olarak geçti.

## Verileriniz

Her şey kendi bilgisayarınızda tek klasörde durur:

| Sistem | Klasör |
|---|---|
| Windows | `%APPDATA%\Neu-Rechnung\Daten` |
| macOS | `~/Library/Application Support/Neu-Rechnung/Daten` |
| Linux | `~/.config/Neu-Rechnung/Daten` |

- Kullanım verisi toplanmaz. Program yalnızca kendi posta sunucunuza ve, siz açarsanız, kendi bulut deponuza, kasanın TSE’sine, kart cihazına ve Shopify ya da Amazon’a bağlanır. Ağınızda cihaz aramasını yalnızca siz düğmeye basınca yapar.
- E-posta parolalarını işletim sistemi şifreler. Yalnızca o bilgisayarda geçerlidirler, başka bilgisayara geçince yeniden girilmeleri gerekir.
- Kesilen belgeler, ödemeler ve gelen dosyalar değiştirmeye ve silmeye karşı kilitlidir. Zincirleme kayıt, veritabanına yapılan müdahaleyi belli eder.
- **Yedek almak sizin sorumluluğunuzdadır.** Ayarlar → Yedekleme bölümünde ikinci bir diskte klasör seçin, her gün otomatik kopya alınır. İsterseniz aynı yerden buluta yedeklemeyi kurun: veriler yüklenmeden önce AES-256 ile şifrelenir, anahtar sizde kalır. Kurtarma dosyası olmadan yedeği kimse açamaz, bu yüzden onu bilgisayardan ayrı bir yerde saklayın.

[Verfahrensdokumentation](docs/verfahrensdokumentation.md) (işlem belgesi) için Almanca bir taslak da var.

## Sınırlar

- Program vergi danışmanlığı yerine geçmez ve GoBD sertifikası yoktur. Yasal durum 25.12.2026 tarihine göre işlendi. İş akışınızı bir Steuerberater'e kontrol ettirin.
- Microsoft 365 ve Outlook.com, parolayla posta almaya izin vermez. Bu faturaları dosya olarak kaydedip gelen kutusuna sürükleyin.
- DATEV dosyası, yayımlanmış biçim tanımına (EXTF 700) göre üretilir. Kestiğiniz faturaları içerir; § 14 Abs. 2 UStG Gutschrift belgeleri ve gelen faturalar içinde yoktur. İlk gerçek kullanımdan önce mali müşavirinizle deneme aktarımı yapın.
- Gelir ve gider özeti vergi beyannamesi değildir, bilançonun yerini de tutmaz. Satır numaraları 2025 ve 2026 formlarına göredir. Şirket aracının özel kullanımı, karşılıklar ve özel amortismanlar yoktur.
- Hesap özeti dosya olarak alınır, bankaya doğrudan bağlantı yoktur. CSV dosyalarını program sütunlarından tanır; bu, hazırladığımız örneklerle sınandı, her bankanın gerçek dosyasıyla değil.
- Fotoğraftaki yazıyı program okumaz. Giderler henüz DATEV dosyasında yoktur.
- Nakit satış yalnızca sertifikalı bir güvenlik modülüyle (TSE) yapılabilir, [§ 146a AO](https://www.gesetze-im-internet.de/ao_1977/__146a.html) bunu şart koşar. Program iki yolu destekler: Epson TSE ve fiskaly’nin bulut TSE’si. fiskaly ile ücretli sözleşmeyi siz yaparsınız. Epson’un USB belleği bilgisayara takılır ve Epson’un Windows sürücüsünü ister. Ağ bağlantılı Epson fiş yazıcılarında microSD sürümü çalışır. Swissbit ve Diebold Nixdorf TSE’leri, arabirimleri açık olmadığı için çalışmaz.
- **Kasa, TSE’ler, kart cihazları ve para çekmecesi şimdiye kadar yalnızca taklitlerle denendi, gerçek cihaz ya da erişimle değil.** Önce ayrı bir deneme firmasında, fiskaly’de test anahtarıyla ya da Epson’un geliştirici TSE’siyle deneyin, gerçek nakit işlemeden önce kurulumu ve dışa aktarmayı mali müşavirinize gösterin. DSFinV-K dosyaları yayımlanmış tanıma göre kontrol edildi, vergi idaresinin denetim yazılımıyla değil. 2029’dan itibaren tutulan kayıtlar için daha yeni bir sürüm zorunludur.
- Kart cihazı ağa bağlı olmalı ve kasalar için ZVT arabirimini sunmalıdır, bunu ödeme kuruluşunuz açar. SumUp Solo da çalışır. Yalnızca seri ya da USB kablosu olan cihazlar desteklenmez.
- Para çekmecesi fiş yazıcısına bağlı olmalıdır. Kendi USB bağlantısı olan çekmeceler çalışmaz.
- **Shopify ve Amazon şimdiye kadar yalnızca taklitlerle denendi, gerçek hesapla değil.** Az sayıda siparişle başlayın ve “Faturaları kendiliğinden kes” seçeneğini önce kapalı bırakın.
- Shopify, Dev Dashboard’da kendi uygulamanızı ister, adımlar programda yazılıdır. Son 60 günün siparişlerini verir. İş müşterisinin vergi numarası (USt-IdNr.) yalnızca müşteri kaydında ya da firma konumunda yazılıysa gelir.
- Amazon’dan otomatik alma için “Profesyonel” satıcı hesabı ve ad ile adresler için Amazon’un onayı gerekir. Kararı Amazon verir ve başka koşulların yanında şifreli disk [ister](https://developer.amazonservices.com/policy-update-for-sp-api). Faturaları sizin yerinize Amazon kesiyorsa (KDV hesaplama hizmeti) bu modülü kullanmayın, yoksa iki fatura oluşur.
- İadelerde Amazon yalnızca kendi kayıtlarını bildirir. Program tutarı önerir, siz onaylarsınız. İade faturaları Amazon’a yüklenmez.
- Mağaza ödemeleri ve kesintileri banka hesabıyla eşleştirilmez, Shopify’a stok bildirilmez. Siparişler, program o firmayla açıkken alınır.
- Yurt dışındaki depolardan giden mal (örneğin Amazon’un Polonya’dan gönderdiği) yalnızca incelemeniz için gösterilir. OSS bildirimini siz yaparsınız.
- Her firmanın bir kasası vardır. Bahşiş, hediye çeki ve birden çok kasiyer yoktur.
- Etiket ve fişlerin ölçüsü PDF üzerinde sınandı, her etiket ve fiş yazıcısında değil. Önce tek etiket basın. Eski fiyat ve son 30 günün en düşük fiyatı (§ 11 PAngV), programda kayıtlı fiyatlara dayanır.
- Çalışma süreleri müşteriye fatura kesmek içindir, çalışanlar için yasal mesai kaydının yerini tutmaz.
- Metraj odaları dikdörtgen kabul eder. Eğimli ve farklı şekiller hesap olarak yazılır. Küçük pencere ve kapıların düşülmemesi kuralı (VOB/C) yalnızca VOB kararlaştırıldıysa geçerlidir ve mesleğe göre değişir. Hazır ayar hepsini düşer.
- Süre dökümü ve metraj sayfası Almancadır. İmza kâğıt üzerinde atılır.
- Bulut yedeği, taklit bir S3 deposuyla ve AWS'nin yayımladığı örneklerle sınandı; henüz her sağlayıcıda gerçek hesapla denenmedi.
- Tek kullanıcı ve tek bilgisayar içindir. Çok kullanıcılı çalışma yoktur.
- macOS ve Linux sürümleri otomatik üretilir, ama henüz az denendi.

## Yardım

Sorularınız için [support@ubden.com](mailto:support@ubden.com) adresine yazın. Sürüm ve işletim sistemi Ayarlar, Hakkında bölümünde yazar.

## Katkı

Hata ve istekleri [Issue](../../issues) olarak yazın; gerçek fatura veya müşteri bilgisi eklemeyin. Derleme adımları [CONTRIBUTING.md](CONTRIBUTING.md), güvenlik açığı bildirimi [SECURITY.md](SECURITY.md) dosyasında.

## Lisans

[Apache-2.0](LICENSE). Doğrulama için Saxonica'nın SaxonJS yazılımı kullanılır; ücretsizdir ama açık kaynak değildir. Üçüncü taraf bileşenlerin tamamı [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) dosyasında. Programı dağıtanlar [NOTICE](NOTICE) dosyasını korur.

Amazon, DATEV, Epson, fiskaly, Shopify, SumUp, ZUGFeRD ve XRechnung adları kendi sahiplerine aittir. Bu projenin onlarla bağlantısı yoktur.

Powered by [Ubden®](https://www.ubden.com/)
