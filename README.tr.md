# Neu-Rechnung: Almanya için ücretsiz, açık kaynak e-fatura programı (XRechnung, ZUGFeRD)

[Deutsch](README.md) | **Türkçe** | [English](README.en.md)

![Neu-Rechnung: XRechnung ve ZUGFeRD kesin, doğrulayın, gönderin ve alın; aboneliksiz ve bulutsuz](docs/images/tr-hero.png)

[![Tests](https://github.com/ubden/neu-rechnung/actions/workflows/test.yml/badge.svg)](https://github.com/ubden/neu-rechnung/actions/workflows/test.yml) [![Sürüm](https://img.shields.io/github/v/release/ubden/neu-rechnung?label=S%C3%BCr%C3%BCm)](https://github.com/ubden/neu-rechnung/releases/latest) [![Lisans](https://img.shields.io/badge/Lisans-Apache--2.0-0b6e4f)](LICENSE) ![Windows, macOS, Linux](https://img.shields.io/badge/Windows%20%7C%20macOS%20%7C%20Linux-0b6e4f)

**XRechnung ve ZUGFeRD kesin, doğrulayın, gönderin ve alın.** Teklif, ödeme ihtarı (Mahnung), banka eşleştirme, gelir gider özeti (EÜR) ve DATEV dışa aktarma da içinde; isterseniz kasa, stok ve online mağaza da. Program kendi bilgisayarınızda çalışır: hesap yok, abonelik yok, fatura sınırı yok. Almanya'da çalışan serbest meslek sahipleri, küçük işletmeler (Kleinunternehmer), ustalar ve esnaf için yapıldı.

### [Neu-Rechnung'u ücretsiz indirin](https://github.com/ubden/neu-rechnung/releases/latest)

Windows, macOS ve Linux için. Program Almanca açılır, Türkçeyi ayarlardan seçersiniz.

[Farkı ne](#neu-rechnungun-farkı) · [Karşılaştırma](#diğer-fatura-programlarıyla-karşılaştırma) · [Özellikler](#özellikler) · [Kurulum](#kurulum) · [Sorular](#sık-sorulan-sorular) · [Sınırlar](#sınırlar)

> **Almanya'da e-fatura zorunluluğu:** İşletmeler 1 Ocak 2025'ten beri e-fatura alabilmek zorunda. Almanya içindeki başka işletmelere kesilen faturalarda geçiş süresi 31 Aralık 2026'da, önceki yılki cirosu en fazla 800.000 € olanlarda 31 Aralık 2027'de biter ([§ 27 Abs. 38 UStG](https://www.gesetze-im-internet.de/ustg_1980/__27.html)). Kleinunternehmer'ler başka biçimde fatura kesmeye devam edebilir, ama e-fatura almak onlar için de zorunludur.

## Neu-Rechnung'un farkı

- **Hatalı e-fatura dışarı çıkmaz.** Her e-fatura kesilmeden önce KoSIT'in resmi kurallarından geçer. Geçmezse program neyin eksik olduğunu söyler. 108 örnek faturanın 108'i [resmi doğrulayıcıdan](#doğrulama-nasıl-çalışır) da geçti.
- **Rakamlarınız sizde kalır.** Faturalar, müşteriler ve fişler kendi bilgisayarınızda bir klasörde durur. Hesap açmazsınız, kullanım verisi toplanmaz. Bulut yedeği yalnızca siz açarsanız çalışır ve kendi anahtarınızla şifrelenir.
- **Gerçekten ücretsiz.** Bütün özellikler açık; istediğiniz kadar fatura, müşteri ve firma. Kaynak kodu Apache-2.0 lisanslı. Ücret ancak üçüncü taraflarda doğar, örneğin kasanın TSE'si için.
- **Mümkün olduğunca az yazarsınız.** Satıcıyı, tutarı ve tarihi program PDF'ten ve e-faturadan okur. Banka hareketine uygun faturayı önerir. Tekrar edenleri aklında tutar.
- **Birçok program yerine tek program.** Teklif, fatura, ihtar, gider, banka, EÜR, stok, etiket, çalışma süresi, metraj, kasa ve online mağaza. İhtiyaç duymadığınızı kapatırsınız, menüden kaybolur.
- **Çift tıklayın, hazır.** Java, LibreOffice, Docker, veritabanı ya da yönetici yetkisi gerekmez. Güncellemeler kendiliğinden gelir.

![Fatura yazılırken PDF sağda oluşur](docs/images/tr-editor.png)

## Diğer fatura programlarıyla karşılaştırma

25.12.2026 itibarıyla, üreticilerin kendi sayfalarında yazdıklarına göre.

| | Neu-Rechnung | Fakturama | Rechly Desktop | Lexware Office | sevdesk |
|---|---|---|---|---|---|
| Fiyat | **0 €** | 0 € | 0 € | ayda 7,90 €'dan, e-fatura kesmek için 12,90 €'dan başlar | ayda 3 fatura ücretsiz, sonrası 12,90 €'dan başlar |
| Açık kaynak | **evet, Apache-2.0** | evet | evet, AGPL-3.0 | hayır | hayır |
| Veriler nerede | **sizin bilgisayarınızda** | sizin bilgisayarınızda | sizin bilgisayarınızda | sağlayıcıda (bulut) | sağlayıcıda (bulut) |
| Çalıştığı yer | Windows, macOS, Linux | Windows, macOS, Linux | Windows, macOS | tarayıcı, Android, iOS | tarayıcı, mobil uygulama |
| Ayrıca gereken | **hiçbir şey** | LibreOffice veya OpenOffice | hiçbir şey | hiçbir şey | hiçbir şey |
| XRechnung ve ZUGFeRD | var | var | var | var | var |
| Ödeme ihtarı (Mahnung) | var, üç aşamalı | var | geciken faturalar listesi, aşamalı ihtar web sürümünde | var | var, aşamalı |
| Online mağazalar | Shopify, Amazon ¹ | xt:Commerce, modified, Gambio, osCommerce, WooCommerce | – | eklentilerle | – |
| TSE'li kasa | **Epson, fiskaly** ¹ | – | – | – | – |
| Banka hareketleri | dosya olarak hesap özeti | – | – | internet bankacılığı bağlantısı | internet bankacılığı bağlantısı |
| KDV ön beyanı (Umsatzsteuer-Voranmeldung) | yok | ortak yazılım üzerinden | – | var, L paketinden itibaren | var |
| Telefon uygulaması | yok | – | web sürümü | var | var |

– : belirtilen sayfalarda yazmıyor. ¹ Şimdiye kadar yalnızca taklitlerle denendi, bkz. [Sınırlar](#sınırlar). Fiyatlara KDV ve süreli indirimler dahil değildir.

Kaynaklar: Fakturama ([özellikler](https://www.fakturama.info/), [indirme sayfası](https://www.fakturama.info/download/), [sürüm 2.2.0](https://www.fakturama.info/version-2-2-0/)), [Rechly Desktop](https://rechly.de/desktop), [Lexware Office](https://www.lexware.de/preise/), [sevdesk](https://sevdesk.de/preise/). Güncel olmayan bir bilgi görürseniz [Issue](../../issues) açın, düzeltelim.

**Başka bir program ne zaman daha uygun:** KDV ön beyanını doğrudan programdan vermek, banka hesabınızı çevrimiçi bağlamak veya telefondan çalışmak istiyorsanız Lexware Office ve sevdesk gibi bulut hizmetleri bunun için yapılmıştır.

## Programa bir bakış

| | |
|---|---|
| ![Açık alacaklar ve ciro özeti](docs/images/tr-home.png)<br>**Genel bakış:** açık ve geciken alacaklar, ciro | ![Gelen e-faturada içerik hatası uyarısı](docs/images/tr-pruefung.png)<br>**Gelen fatura:** okunur hâlde, hatası açıklanmış |
| ![Hesap hareketleri ve program önerileri](docs/images/tr-banka.png)<br>**Banka:** program eşleşmeyi önerir, siz onaylarsınız | ![Çalışma süreleri, sayaç ve faturalanmamış tutar](docs/images/tr-sure.png)<br>**Çalışma süresi:** sayaçtan faturaya |
| ![Etiket tasarımı ve A4 kâğıdın önizlemesi](docs/images/tr-etiket.png)<br>**Etiketler:** barkod, fiyat, yarım kâğıda devam | ![Shopify ve Amazon siparişleri, fatura için hazır](docs/images/de-shops.png)<br>**Online mağazalar:** tek tıkla bütün faturalar (Almanca ekran) |

Görsellerdeki bütün firma ve kişiler uydurmadır.

## Özellikler

### Fatura ve e-fatura

- **E-fatura keser:** ZUGFeRD (içinde veri taşıyan PDF) veya XRechnung (CII ve UBL). Her e-fatura kesilmeden önce resmi kurallarla doğrulanır. Hatalı e-fatura kesilemez.
- **E-fatura doğrular:** XML veya PDF dosyasını pencereye sürükleyin. Rapor biçim hatasını, kural ihlalini ve içerik hatasını ayrı gösterir.
- **Fatura alır:** dosyadan, kaydedilmiş e-postadan veya doğrudan posta kutunuzdan (IMAP). Posta kutusu yalnızca okunur, hiçbir ileti silinmez.
- **E-postayla gönderir:** kendi posta sunucunuz (SMTP) üzerinden.
- **Şablonlar:** logo, banka bilgisi ve GiroCode içeren beş hazır tasarım. Canlı önizlemeli düzenleyiciyle kendi şablonunuzu da yapabilirsiniz.
- **Tekliften faturaya:** isteğe bağlı kalemli teklif, sipariş onayı (Auftragsbestätigung), kısmi teslimi de bilen irsaliye (Lieferschein) ve toplu fatura. Ne kadar teslim edilecek ve faturalanacak kaldığını program hesaplar.
- **Açık alacak takibi, ödeme ihtarı (Mahnung) ve tekrarlayan faturalar.**
- **Her belgede iç not ve ek dosya,** gönderirken CC ve BCC, kendi dosya adı düzeniniz.

### Para ve vergi

- **Banka:** internet bankacılığından indirdiğiniz hesap özetini (CAMT, MT940, CSV veya Excel) pencereye sürükleyin. Program ödemelere uygun faturayı önerir; Skonto, kısmi ödeme ve toplu havaleyi de tanır, tekrar edenleri öğrenir.
- **Giderler:** fişi fotoğraf, PDF veya e-fatura olarak bırakın. PDF ve e-faturadan satıcıyı, tutarı, tarihi ve KDV'yi program okur; fotoğrafta genellikle üç alan doldurursunuz.
- **Gelir ve gider özeti (EÜR):** Anlage EÜR formunun satırlarına göre; amortisman, %70 temsil yemeği ve kilometre gideri dahil. Mali müşavir için PDF ve CSV olarak alınır.
- **DATEV dışa aktarma** (SKR03 ve SKR04 için Buchungsstapel) ve bütün belgelerin ZIP arşivi.

### Usta ve hizmet işleri

- **Çalışma süresi:** “8-12, 13-16:30” yazın ya da sayacı başlatın. Müşteri, iş ve saat ücreti son kullanımdan hazır gelir. Açık süreler birkaç tıkla süre dökümü ekli faturaya dönüşür, isterseniz önce müşteriye imzalatacağınız sayfayı basarsınız.
- **Metraj (Aufmaß):** odayı bir kez ölçün; duvar, tavan, zemin ve çevreyi program hesaplar. “3,20 x 2,50 - 0,8” gibi hesapları da anlar. Kalemler ve fiyatlar tekliften veya siparişten gelir. Fatura ölçülen miktara göre, hakediş veya kesin hesap olarak da kesilir ve metraj sayfası eklenir.
- **Özel müşteriler için işçilik tutarı** (§ 35a EStG): payı biliniyorsa program faturaya kendisi yazar.

### Dükkân ve kasa

- **Hızlı satış:** ürünü okutun veya dokunun, kartla, GiroCode ile ya da faturayla satın. Belge A4 veya 80 ve 58 mm fiş olarak basılır, iade birkaç tıkla biter.
- **Kart cihazı ve para çekmecesi:** Ayarlar, Cihazlar altında bir kez bağlanır. Tutar kart cihazına kendiliğinden gider, ödeme geçince belge hazırdır; iade, iptal ve açık faturalarda da böyledir. Bağlantı koparsa program ödemenin geçip geçmediğini cihaza sorar. Çekmece nakitte kendiliğinden açılır.
- **Nakit kasa** (siz açana kadar kapalıdır): banknota dokunun, para üstü ekranda. Her işlem bir TSE ile imzalanır: Epson’un USB belleği ya da microSD kartı veya fiskaly’nin bulut TSE’si. Fişte QR kod bulunur. Bozuk para, nakit gider, gün sonu, vergi dairesine bildirim bilgileri, TSE verileriyle DSFinV-K 2.4 dışa aktarması ve DATEV için kasa defteri de içindedir. Koşullar [Sınırlar](#sınırlar) bölümünde.
- **Stok:** satış ve irsaliye stoktan düşer, tedarikçinin e-faturası isterseniz stoğa ekler. El okuyucusuyla sayım, azalan ürün uyarısı ve değeriyle birlikte envanter listesi vardır.
- **Etiketler:** barkodlu, birim fiyatlı (Grundpreis) ve depozitolu fiyat etiketleri; yaygın A4 kâğıtları ve etiket yazıcıları hazır gelir. Yarım kalan kâğıtta program boş yerden devam eder. Kendi tasarımınızı fareyle yaparsınız.

### Online satış

- **Online mağazalar** (siz açana kadar kapalıdır): Shopify ve Amazon siparişleri kendiliğinden gelir. Tek tıkla hazır olan bütün faturalar kesilir, müşteriye e-postayla gider ya da Amazon’daki müşteri hesabına yüklenir. İadelerden iade faturası oluşur. Program belirsiz durumda tahmin yürütmez, nedenini yazıp size gösterir. Diğer AB ülkelerine satışta varış ülkesinin vergi oranı kullanılır, OSS bildirimi için rakamlar hazırdır. Amazon için kayıt olmadan da çalışır, Seller Central raporu yeterlidir.

### Büro ve güvenlik

- **Birden çok firma:** her birinin veritabanı, numaraları ve yedeği ayrıdır.
- **Eski programdan geçiş:** müşteri ve ürünleri CSV veya Excel dosyasından alır, sütunları kendisi tanır.
- **Modüller:** ihtiyaç duymadığınız özelliği kapatırsınız, menüden kaybolur.
- **İsterseniz buluta yedek:** şifreli ve her gün. Hetzner, IONOS, OVHcloud, AWS ve Wasabi hazır gelir; OneDrive, Dropbox, Nextcloud veya iCloud klasörünüz varsa o da olur.
- **Üç dil:** Almanca, İngilizce ve Türkçe, ayarlardan değişir. Müşteriye giden belgeler Almanca kalır.

## Kurulum

1. [Releases](https://github.com/ubden/neu-rechnung/releases/latest) sayfasından sisteminize uygun dosyayı indirin: Windows `.exe`, macOS `.dmg`, Linux `.AppImage`.
2. Windows'ta dosyaya çift tıklayın: program soru sormadan, yönetici yetkisi istemeden kurulur ve kendiliğinden açılır.
3. İlk açılışta firma bilgilerinizi, vergi numaranızı ve banka bilgilerinizi girin. Ardından ilk faturanızı kesebilirsiniz.

Java, Docker veya ayrı bir veritabanı kurmanız gerekmez. Güncellemede ve kaldırmada faturalarınız silinmez; Windows'ta `%APPDATA%\Neu-Rechnung` klasöründe durur.

**Güncellemeler kendiliğinden gelir.** Program GitHub’a bakar, yeni sürümü arka planda indirir ve siz programdan çıkınca kurar. Beklemek istemezseniz sol alttaki “Şimdi yeniden başlat” düğmesine basın. Ayarlar → Hakkında bölümünden kapatabilirsiniz. macOS’ta program yalnızca yeni sürümü haber verir, çünkü Apple kendi kendine kurulum için satın alınmış bir sertifika ister.

> Kurulum dosyaları henüz satın alınmış bir sertifikayla imzalı değil. Bu yüzden Windows "Bilgisayarınız Windows tarafından korundu" uyarısı verir (Ek bilgi → Yine de çalıştır). macOS'ta Sistem Ayarları → Gizlilik ve Güvenlik bölümünden izin vermeniz gerekir. Her sürümde, indirdiğiniz dosyayı karşılaştırabileceğiniz bir `SHA256SUMS.txt` bulunur.

## Sık sorulan sorular

**Neu-Rechnung gerçekten ücretsiz mi?**
Evet. Ücretli paket, fatura sınırı veya kilitli özellik yoktur. Kaynak kodu Apache-2.0 lisansıyla herkese açıktır.

**Bununla ücretsiz XRechnung ve ZUGFeRD kesebilir miyim?**
Evet, ikisini de. XRechnung CII veya UBL olarak çıkar, örneğin Leitweg-ID isteyen resmi kurumlar için. ZUGFeRD ise herkesin açabildiği bir PDF'tir.

**Bir e-faturayı yalnızca açıp kontrol edebilir miyim?**
Evet. XML veya PDF dosyasını pencereye sürükleyin, program içeriği okunur hâlde gösterir ve bulduğu hataları açıklar.

**Program internetsiz çalışır mı?**
Evet. Fatura yazmak, doğrulamak, yazdırmak ve kaydetmek için bağlantı gerekmez. İnternet yalnızca e-posta, güncelleme ve sizin açtığınız hizmetler için kullanılır.

**Lexware Office (eski adıyla lexoffice) veya sevdesk yerine kullanılabilir mi?**
Fatura, teklif, ihtar, gider ve EÜR hazırlığı için evet. KDV ön beyanı, internet bankacılığı bağlantısı, maaş bordrosu ve telefon uygulaması burada yoktur.

**§ 19 UStG'ye göre Kleinunternehmer'e uygun mu?**
Evet. Kurulumda bir kutuyu işaretlemeniz yeter; program faturayı KDV'siz keser ve yasanın istediği notu ekler.

**Programın GoBD sertifikası var mı?**
Hayır. Kesilen belgeler değiştirilmeye karşı kilitlidir ve kayıt defteri müdahaleyi belli eder. İş akışınızın GoBD'ye uyması size de bağlıdır. İşlem belgesi (Verfahrensdokumentation) için bir taslak hazırdır.

**Verilerimi istediğimde dışarı alabilir miyim?**
Evet. Bütün belgeler ZIP arşivi, kayıtlar DATEV dosyası, özetler CSV olarak alınır. Veritabanı sıradan bir SQLite dosyasıdır.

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

Vergi durumları: %19, %7, %0 (§ 12 Abs. 3), küçük işletme (§ 19), verginin alıcıda olması (§ 13b), AB içi teslim, ihracat, § 4 muafiyetleri, fark vergilendirmesi (§ 25a), seyahat hizmeti (§ 25), AB üçgen işlemi (§ 25b), One-Stop-Shop ile uzaktan satış (§ 18j). Yasanın istediği Almanca ibareleri program kendisi ekler.

![Gelen e-faturada içerik hatası uyarısı](docs/images/tr-pruefung.png)

## Doğrulama nasıl çalışır

KoSIT'in XRechnung 3.0.2 için resmi kuralları (31.08.2026 sürümü), EN 16931 kuralları 1.3.16 ve XML şemaları kullanılır. Hepsi kendi bilgisayarınızda çalışır.

25.12.2026 itibarıyla:

- Bütün belge türlerini ve vergi durumlarını kapsayan 108 örnek faturanın 108'i [resmi KoSIT doğrulayıcısından](https://github.com/itplr-kosit/validator) da geçti.
- Taklit mağaza siparişlerinden kesilen 8 e-faturanın 8'i KoSIT doğrulayıcısından ve veraPDF'ten geçti.
- Resmi XRechnung test paketinde yanlış alarm yok.
- 9 örnek PDF'in 9'u veraPDF'te PDF/A-3b olarak geçti.

## Verileriniz

Her şey kendi bilgisayarınızda tek klasörde durur:

| Sistem | Klasör |
|---|---|
| Windows | `%APPDATA%\Neu-Rechnung\Daten` |
| macOS | `~/Library/Application Support/Neu-Rechnung/Daten` |
| Linux | `~/.config/Neu-Rechnung/Daten` |

- Kullanım verisi toplanmaz. Program yalnızca kendi posta sunucunuza ve, siz açarsanız, kendi bulut deponuza, kasanın TSE’sine, kart cihazına ve Shopify ya da Amazon’a bağlanır. Buna günde iki kez GitHub’a sorulan yeni sürüm sorusu eklenir. Bu sorguda kimliğiniz veya verileriniz bulunmaz, isterseniz kapatırsınız. Ağınızda cihaz aramasını yalnızca siz düğmeye basınca yapar.
- E-posta parolalarını işletim sistemi şifreler. Yalnızca o bilgisayarda geçerlidirler, başka bilgisayara geçince yeniden girilmeleri gerekir.
- Kesilen belgeler, ödemeler ve gelen dosyalar değiştirmeye ve silmeye karşı kilitlidir. Zincirleme kayıt, veritabanına yapılan müdahaleyi belli eder.
- **Yedek almak sizin sorumluluğunuzdadır.** Ayarlar → Yedekleme bölümünde ikinci bir diskte klasör seçin, her gün otomatik kopya alınır. İsterseniz aynı yerden buluta yedeklemeyi kurun: veriler yüklenmeden önce AES-256 ile şifrelenir, anahtar sizde kalır. Kurtarma dosyası olmadan yedeği kimse açamaz, bu yüzden onu bilgisayardan ayrı bir yerde saklayın.
- Yeni sürüm veritabanını dönüştürürse eski hâli 30 gün boyunca `Vor dem Update` klasöründe kalır.

[Verfahrensdokumentation](docs/verfahrensdokumentation.md) (işlem belgesi) için Almanca bir taslak da var.

## Sınırlar

Programa güvenmeden önce bu maddeleri okuyun.

- Program vergi danışmanlığı yerine geçmez ve GoBD sertifikası yoktur. Yasal durum 25.12.2026 tarihine göre işlendi. İş akışınızı bir Steuerberater'e kontrol ettirin.
- **Kasa, TSE’ler, kart cihazları ve para çekmecesi şimdiye kadar yalnızca taklitlerle denendi, gerçek cihaz ya da erişimle değil.** Önce ayrı bir deneme firmasında, fiskaly’de test anahtarıyla ya da Epson’un geliştirici TSE’siyle deneyin, gerçek nakit işlemeden önce kurulumu ve dışa aktarmayı mali müşavirinize gösterin. DSFinV-K dosyaları yayımlanmış tanıma göre kontrol edildi, vergi idaresinin denetim yazılımıyla değil. 2029’dan itibaren tutulan kayıtlar için daha yeni bir sürüm zorunludur.
- **Shopify ve Amazon şimdiye kadar yalnızca taklitlerle denendi, gerçek hesapla değil.** Az sayıda siparişle başlayın ve “Faturaları kendiliğinden kes” seçeneğini önce kapalı bırakın.
- DATEV dosyası, yayımlanmış biçim tanımına (EXTF 700) göre üretilir. Kestiğiniz faturaları içerir; § 14 Abs. 2 UStG Gutschrift belgeleri ve gelen faturalar içinde yoktur. İlk gerçek kullanımdan önce mali müşavirinizle deneme aktarımı yapın.
- Tek kullanıcı ve tek bilgisayar içindir. Çok kullanıcılı çalışma yoktur.
- Her sürüm macOS ve Linux’ta otomatik olarak kurulur, açılır ve bir e-faturayla denenir. Günlük kullanımda ise oralarda henüz az denendi.

<details>
<summary>Diğer sınırların tamamı</summary>

- Microsoft 365 ve Outlook.com, parolayla posta almaya izin vermez. Bu faturaları dosya olarak kaydedip gelen kutusuna sürükleyin.
- Gelir ve gider özeti vergi beyannamesi değildir, bilançonun yerini de tutmaz. Satır numaraları 2025 ve 2026 formlarına göredir. Şirket aracının özel kullanımı, karşılıklar ve özel amortismanlar yoktur.
- Hesap özeti dosya olarak alınır, bankaya doğrudan bağlantı yoktur. CSV dosyalarını program sütunlarından tanır; bu, hazırladığımız örneklerle sınandı, her bankanın gerçek dosyasıyla değil.
- Fotoğraftaki yazıyı program okumaz. Giderler henüz DATEV dosyasında yoktur.
- Nakit satış yalnızca sertifikalı bir güvenlik modülüyle (TSE) yapılabilir, [§ 146a AO](https://www.gesetze-im-internet.de/ao_1977/__146a.html) bunu şart koşar. Program iki yolu destekler: Epson TSE ve fiskaly’nin bulut TSE’si. fiskaly ile ücretli sözleşmeyi siz yaparsınız. Epson’un USB belleği bilgisayara takılır ve Epson’un Windows sürücüsünü ister. Ağ bağlantılı Epson fiş yazıcılarında microSD sürümü çalışır. Swissbit ve Diebold Nixdorf TSE’leri, arabirimleri açık olmadığı için çalışmaz.
- Kart cihazı ağa bağlı olmalı ve kasalar için ZVT arabirimini sunmalıdır, bunu ödeme kuruluşunuz açar. SumUp Solo da çalışır. Yalnızca seri ya da USB kablosu olan cihazlar desteklenmez.
- Para çekmecesi fiş yazıcısına bağlı olmalıdır. Kendi USB bağlantısı olan çekmeceler çalışmaz.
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

</details>

## Yardım

Sorularınız için [support@ubden.com](mailto:support@ubden.com) adresine yazın. Sürüm ve işletim sistemi Ayarlar, Hakkında bölümünde yazar.

## Katkı

Hata ve istekleri [Issue](../../issues) olarak yazın; gerçek fatura veya müşteri bilgisi eklemeyin. Derleme adımları [CONTRIBUTING.md](CONTRIBUTING.md), güvenlik açığı bildirimi [SECURITY.md](SECURITY.md) dosyasında.

## Lisans

[Apache-2.0](LICENSE). Doğrulama için Saxonica'nın SaxonJS yazılımı kullanılır; ücretsizdir ama açık kaynak değildir. Üçüncü taraf bileşenlerin tamamı [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) dosyasında. Programı dağıtanlar [NOTICE](NOTICE) dosyasını korur.

Amazon, DATEV, Epson, Fakturama, fiskaly, Lexware, Rechly, sevdesk, Shopify, SumUp, ZUGFeRD ve XRechnung adları kendi sahiplerine aittir. Bu projenin onlarla bağlantısı yoktur.

Powered by [Ubden®](https://www.ubden.com/)
