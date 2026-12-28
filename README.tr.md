# Neu-Rechnung: Almanya için ücretsiz, açık kaynak e-fatura programı (XRechnung, ZUGFeRD)

[Deutsch](README.md) | **Türkçe** | [English](README.en.md)

![Neu-Rechnung: XRechnung ve ZUGFeRD kesin, doğrulayın, gönderin ve alın; aboneliksiz ve bulutsuz](docs/images/tr-hero.png)

[![Tests](https://github.com/ubden/neu-rechnung/actions/workflows/test.yml/badge.svg)](https://github.com/ubden/neu-rechnung/actions/workflows/test.yml) [![Sürüm](https://img.shields.io/github/v/release/ubden/neu-rechnung?label=S%C3%BCr%C3%BCm)](https://github.com/ubden/neu-rechnung/releases/latest) [![Lisans](https://img.shields.io/badge/Lisans-Apache--2.0-0b6e4f)](LICENSE) ![Windows, macOS, Linux](https://img.shields.io/badge/Windows%20%7C%20macOS%20%7C%20Linux-0b6e4f)

**XRechnung ve ZUGFeRD kesin, doğrulayın, gönderin ve alın.** Teklif, ödeme ihtarı (Mahnung), banka eşleştirme, gelir gider özeti (EÜR) ve DATEV dışa aktarma da içinde; isterseniz kasa, stok ve online mağaza da. Program kendi bilgisayarınızda çalışır: hesap yok, abonelik yok, fatura sınırı yok. Almanya'da çalışan serbest meslek sahipleri, küçük işletmeler (Kleinunternehmer), ustalar ve esnaf için yapıldı.

### [Neu-Rechnung'u ücretsiz indirin](https://github.com/ubden/neu-rechnung/releases/latest)

Windows, macOS ve Linux için. Program Almanca açılır, Türkçeyi ayarlardan seçersiniz. Diğer görseller ve üç adımlık kullanım [ürün sayfasında](https://www.ubden.com/services/software-development/products/neu-rechnung?lang=tr).

### [Demoyu tarayıcıda deneyin](https://ubden.github.io/neu-rechnung/?lang=tr)

Kurulum ve kayıt yok, uydurma bir firmayla açılır. Girdikleriniz tarayıcıda kalır, sekmeyi kapatınca silinir.

[Farkı ne](#neu-rechnungun-farkı) · [Karşılaştırma](#diğer-fatura-programlarıyla-karşılaştırma) · [Özellikler](#özellikler) · [Kurulum](#kurulum) · [Sunucu](#birden-çok-kişi-ve-telefon-için) · [Sorular](#sık-sorulan-sorular) · [Sınırlar](#sınırlar)

> **Almanya'da e-fatura zorunluluğu:** İşletmeler 1 Ocak 2025'ten beri e-fatura alabilmek zorunda. Almanya içindeki başka işletmelere kesilen faturalarda geçiş süresi 31 Aralık 2026'da, önceki yılki cirosu en fazla 800.000 € olanlarda 31 Aralık 2027'de biter ([§ 27 Abs. 38 UStG](https://www.gesetze-im-internet.de/ustg_1980/__27.html)). Kleinunternehmer'ler başka biçimde fatura kesmeye devam edebilir, ama e-fatura almak onlar için de zorunludur.

## Neu-Rechnung'un farkı

- **Hatalı e-fatura dışarı çıkmaz.** Her e-fatura kesilmeden önce KoSIT'in resmi kurallarından geçer. Geçmezse program neyin eksik olduğunu söyler. 108 örnek faturanın 108'i [resmi doğrulayıcıdan](#doğrulama-nasıl-çalışır) da geçti.
- **Rakamlarınız sizde kalır.** Faturalar, müşteriler ve fişler kendi bilgisayarınızda bir klasörde durur. Hesap açmazsınız, kullanım verisi toplanmaz. Bulut yedeği yalnızca siz açarsanız çalışır ve kendi anahtarınızla şifrelenir.
- **Gerçekten ücretsiz.** Bütün özellikler açık; istediğiniz kadar fatura, müşteri ve firma. Kaynak kodu Apache-2.0 lisanslı. Ücret ancak üçüncü taraflarda doğar, örneğin kasanın TSE'si için.
- **Mümkün olduğunca az yazarsınız.** Satıcıyı, tutarı ve tarihi program PDF'ten ve e-faturadan okur. Banka hareketine uygun faturayı önerir. Tekrar edenleri aklında tutar.
- **Birçok program yerine tek program.** Teklif, fatura, ihtar, gider, banka, EÜR, stok, etiket, çalışma süresi, metraj, kasa ve online mağaza. İhtiyaç duymadığınızı kapatırsınız, menüden kaybolur.
- **Çift tıklayın, hazır.** Java, LibreOffice, Docker, veritabanı ya da yönetici yetkisi gerekmez. Güncellemeler kendiliğinden gelir.
- **İsterseniz birlikte çalışırsınız.** Kendi [sunucunuzda](docs/server.md) (beta) Neu-Rechnung tarayıcıda ve telefonda, kullanıcılar ve rollerle çalışır. Veriler yine sizde kalır.

![Fatura yazılırken PDF sağda oluşur](docs/images/tr-editor.png)

## Diğer fatura programlarıyla karşılaştırma

29.12.2026 itibarıyla, üreticilerin kendi sayfalarında yazdıklarına göre.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/tr-vergleich-dunkel.png">
  <img alt="Neu-Rechnung, Fakturama, Rechly Desktop, Lexware Office ve sevdesk karşılaştırması: fiyat, açık kaynak, verilerin yeri, e-fatura, ihtar, online mağazalar, kasa, banka, KDV ve telefon. Bütün bilgiler aşağıdaki tabloda metin olarak da var." src="docs/images/tr-vergleich.png">
</picture>

<details>
<summary>Bütün ayrıntılarıyla tablo hali</summary>

| | Neu-Rechnung | Fakturama | Rechly Desktop | Lexware Office | sevdesk |
|---|---|---|---|---|---|
| Fiyat | **0 €** | 0 € | 0 € | ayda 7,90 €'dan, e-fatura kesmek için 12,90 €'dan başlar | ayda 3 fatura ücretsiz, sonrası ayda 11,90 €, 24 ay taahhütle 8,90 €'dan başlar |
| Açık kaynak | **evet, Apache-2.0** | evet | evet, AGPL-3.0 | hayır | hayır |
| Veriler nerede | **sizin bilgisayarınızda veya sunucunuzda** | sizin bilgisayarınızda | sizin bilgisayarınızda | sağlayıcıda (bulut) | sağlayıcıda (bulut) |
| Çalıştığı yer | Windows, macOS, Linux, kendi sunucunuzla tarayıcı | Windows, macOS, Linux | Windows, macOS | tarayıcı, Android, iOS | tarayıcı, mobil uygulama |
| Ayrıca gereken | **hiçbir şey** | LibreOffice veya OpenOffice | hiçbir şey | hiçbir şey | hiçbir şey |
| XRechnung ve ZUGFeRD | var | var | var | var | var |
| Ödeme ihtarı (Mahnung) | var, üç aşamalı | var | geciken faturalar listesi, aşamalı ihtar web sürümünde | var | var, aşamalı, Buchhaltung paketinden itibaren |
| Online mağazalar | Shopify, Amazon, Gambio, xt:Commerce, modified, osCommerce ¹ | xt:Commerce, modified, Gambio, osCommerce, WooCommerce deneme aşamasında | – | eklentilerle | iş ortaklarının entegrasyonlarıyla |
| TSE'li kasa | **Epson, fiskaly** ¹ | – | – | – | – |
| Banka hareketleri | dosya olarak hesap özeti, sınırsız hesap. Kendi kaydınızla doğrudan alma (FinTS) ¹ | – | – | internet bankacılığı bağlantısı | internet bankacılığı bağlantısı, Buchhaltung paketinden itibaren |
| Kasa defteri (Kassenbuch) | var | – | – | var, L paketinden itibaren | [var](https://hilfe.sevdesk.de/de/articles/9360787-kassenbuch), Buchhaltung paketinden itibaren |
| KDV ön beyanı (Umsatzsteuer-Voranmeldung) | rakamlar ve Mein ELSTER’e yüklenecek dosya. Kendi geliştirici erişiminizle doğrudan gönderim ¹ | ortak yazılım üzerinden | – | var, L paketinden itibaren | var, Buchhaltung paketinden itibaren |
| Telefon uygulaması | kendi sunucunuzla, tarayıcıdan kurulur ¹ | – | web sürümü | var | var |

</details>

– : belirtilen sayfalarda yazmıyor. ¹ Henüz gerçek cihaz, mağaza veya gerçek gönderimle denenmedi, bkz. [Sınırlar](#sınırlar). Fiyatlara KDV ve süreli indirimler dahil değildir.

Kaynaklar: Fakturama ([özellikler](https://www.fakturama.info/), [indirme sayfası](https://www.fakturama.info/download/), [sürüm 2.2.0](https://www.fakturama.info/version-2-2-0/)), [Rechly Desktop](https://rechly.de/desktop), [Lexware Office](https://www.lexware.de/preise/), sevdesk ([fiyatlar](https://sevdesk.de/preise/), [entegrasyonlar](https://sevdesk.de/integrationen/)). Güncel olmayan bir bilgi görürseniz [Issue](../../issues) açın, düzeltelim.

**Başka bir program ne zaman daha uygun:** KDV ön beyanını Mein ELSTER ve kendi geliştirici erişiminiz olmadan vermek, banka hesabınızı kendiniz kayıt yaptırmadan çevrimiçi bağlamak veya kendi sunucunuzu kurmadan telefondan çalışmak istiyorsanız Lexware Office ve sevdesk gibi bulut hizmetleri bunun için yapılmıştır.

## Programa bir bakış

| | |
|---|---|
| ![Açık alacaklar ve ciro özeti](docs/images/tr-home.png)<br>**Genel bakış:** açık ve geciken alacaklar, ciro | ![Gelen e-faturada içerik hatası uyarısı](docs/images/tr-pruefung.png)<br>**Gelen fatura:** okunur hâlde, hatası açıklanmış |
| ![Banka hesapları, PayPal ve kasa defteri, bakiyeleriyle](docs/images/tr-konten.png)<br>**Banka ve kasa:** bütün hesaplar ve bakiyeleri | ![KDV ön beyanı: tutar, son gün ve ELSTER dosyası](docs/images/tr-ustva.png)<br>**KDV ön beyanı:** tutar, son gün, ELSTER dosyası |
| ![Hesap hareketleri ve program önerileri](docs/images/tr-banka.png)<br>**Banka:** program eşleşmeyi önerir, siz onaylarsınız | ![Çalışma süreleri, sayaç ve faturalanmamış tutar](docs/images/tr-sure.png)<br>**Çalışma süresi:** sayaçtan faturaya |
| ![Etiket tasarımı ve A4 kâğıdın önizlemesi](docs/images/tr-etiket.png)<br>**Etiketler:** barkod, fiyat, yarım kâğıda devam | ![Online mağaza siparişleri, fatura için hazır](docs/images/de-shops.png)<br>**Online mağazalar:** tek tıkla bütün faturalar (Almanca ekran) |
| ![Bankadan alınan hareketler ve eşleştirme önerileri](docs/images/tr-kontoabruf.png)<br>**Hesap sorgulama (beta):** hareketler doğrudan bankadan | ![KDV ön beyanı ve doğrudan ELSTER’e gönderme düğmesi](docs/images/tr-elster.png)<br>**ELSTER (beta):** ön beyanı doğrudan gönderin |
| ![Arşiv, kayıt defteri denetimi, işleyiş belgesi ve ay kapatma tek sayfada](docs/images/tr-ordnung.png)<br>**Vergi denetimi:** gereken her şey tek sayfada | ![Kullanıcılar ve rolleri, işletme sahibinden vergi denetimine](docs/images/tr-benutzer.png)<br>**Kullanıcılar:** herkesin kendi rolü var |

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

- **Banka hesapları:** İlk kurulumda yazdığınız IBAN varsayılan hesabınızdır; her faturada, GiroCode’da ve e-faturada yer alır. Yeni hesap için IBAN yeterlidir. Tek bir faturada başka hesap seçebilirsiniz, her ödemede paranın hangi hesaba geldiği görünür. PayPal ve kredi kartı da listeye eklenir.
- **Hesap özetleri:** internet bankacılığından indirdiğiniz özeti (CAMT, MT940, CSV veya Excel) pencereye sürükleyin. Hangi hesaba ait olduğunu program dosyadan anlar.
- **ELSTER’e doğrudan gönderim (beta)** (siz açana kadar kapalıdır): Ön beyan, düzeltme, sürekli ek süre (Dauerfristverlängerung) ve özel ön ödeme programın içinden vergi dairesine gider. Önce resmi denetim çalışır; aktarım numarası ve protokol saklanır. Bunun için ELSTER’de kendi geliştirici erişiminiz ve vergi idaresinin ERiC yazılımı gerekir. ERiC programla birlikte gelmez, başvurunuz da reddedilebilir. Çoğu kişi için dosya yükleme daha kolay yoldur.
- **Hesap sorgulama (FinTS, beta)** (siz açana kadar kapalıdır): Hareketler tek düğmeyle veya her gün doğrudan Alman bankanızdan gelir; onay banka uygulamasında, photoTAN veya chipTAN ile. Bunun için bir kez Alman bankalar birliğinden ücretsiz kayıt numarası alırsınız, program adımları gösterir. Yalnızca okur, para gönderemez.
- **Kasa defteri** (siz açana kadar kapalıdır): ara sıra nakit alan ve elle makbuz yazan işletmeler için. Bakiye, faturaya nakit ödeme, gider, bankaya yatırma, sayım ve aylık PDF. Kayıtlar yalnızca ters kayıtla geri alınır.
- **KDV ön beyanı:** Program rakamları fatura ve giderlerden hesaplar, son günü söyler ve Mein ELSTER’e yüklenecek dosyayı hazırlar. Her rakamın arkasındaki belgeleri gösterir. Beyanı orada siz gönderirsiniz. Program ödemelere uygun faturayı önerir; Skonto, kısmi ödeme ve toplu havaleyi de tanır, tekrar edenleri öğrenir.
- **Giderler:** fişi fotoğraf, PDF veya e-fatura olarak bırakın. PDF ve e-faturadan satıcıyı, tutarı, tarihi ve KDV'yi program okur; fotoğrafta genellikle üç alan doldurursunuz.
- **Gelir ve gider özeti (EÜR):** Anlage EÜR formunun satırlarına göre; amortisman, %70 temsil yemeği ve kilometre gideri dahil. Mali müşavir için PDF ve CSV olarak alınır.
- **DATEV dışa aktarma** (SKR03 ve SKR04 için Buchungsstapel) ve bütün belgelerin ZIP arşivi.
- **Vergi denetimi için düzen**: Aylar kapatılabilir, bundan sonra düzeltme yalnızca karşı kayıtla yapılır. Verfahrensdokumentation belgesini program ayarlarınızdan doldurur ve her sürümü saklar. Arşivde bütün listeler ve maliyenin tanımlama standardına göre bir index.xml bulunur.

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

- **Online mağazalar** (siz açana kadar kapalıdır): Shopify, Amazon, Gambio, xt:Commerce, modified ve osCommerce siparişleri kendiliğinden gelir. Tek tıkla hazır olan bütün faturalar kesilir, müşteriye e-postayla gider ya da Amazon’daki müşteri hesabına yüklenir. İadelerden iade faturası oluşur. Program belirsiz durumda tahmin yürütmez, nedenini yazıp size gösterir. Diğer AB ülkelerine satışta varış ülkesinin vergi oranı kullanılır, OSS bildirimi için rakamlar hazırdır. Amazon için kayıt olmadan da çalışır, Seller Central raporu yeterlidir. xt:Commerce, modified ve osCommerce için program küçük bir dosya hazırlar, siz mağazaya yüklersiniz: yalnızca okur ve yalnızca sizin programınıza cevap verir.

### Büro ve güvenlik

- **Birden çok firma:** her birinin veritabanı, numaraları ve yedeği ayrıdır.
- **Eski programdan geçiş:** müşteri ve ürünleri CSV veya Excel dosyasından alır, sütunları kendisi tanır.
- **Modüller:** ihtiyaç duymadığınız özelliği kapatırsınız, menüden kaybolur.
- **İsterseniz buluta yedek:** şifreli ve her gün. Hetzner, IONOS, OVHcloud, AWS ve Wasabi hazır gelir; OneDrive, Dropbox, Nextcloud veya iCloud klasörünüz varsa o da olur.
- **Birden çok kişi (beta):** Kendi sunucunuzda işletme sahibinden mali müşavire kadar roller, kendi rolleriniz, taslak onayı ve iki adımlı giriş.
- **Üç dil:** Almanca, İngilizce ve Türkçe, ayarlardan değişir. Müşteriye giden belgeler Almanca kalır.

## Kurulum

1. [Releases](https://github.com/ubden/neu-rechnung/releases/latest) sayfasından sisteminize uygun dosyayı indirin: Windows `.exe`, macOS `.dmg`, Linux `.AppImage`.
2. Windows'ta dosyaya çift tıklayın: program soru sormadan, yönetici yetkisi istemeden kurulur ve kendiliğinden açılır.
3. İlk açılışta firma bilgilerinizi, vergi numaranızı ve banka bilgilerinizi girin. Ardından ilk faturanızı kesebilirsiniz.

Java, Docker veya ayrı bir veritabanı kurmanız gerekmez. Güncellemede ve kaldırmada faturalarınız silinmez; Windows'ta `%APPDATA%\Neu-Rechnung` klasöründe durur.

**Güncellemeler kendiliğinden gelir.** Program GitHub’a bakar, yeni sürümü arka planda indirir ve siz programdan çıkınca kurar. Beklemek istemezseniz sol alttaki “Şimdi yeniden başlat” düğmesine basın. Ayarlar → Hakkında bölümünden kapatabilirsiniz. macOS’ta program yalnızca yeni sürümü haber verir, çünkü Apple kendi kendine kurulum için satın alınmış bir sertifika ister.

> Kurulum dosyaları henüz satın alınmış bir sertifikayla imzalı değil. Bu yüzden Windows "Bilgisayarınız Windows tarafından korundu" uyarısı verir (Ek bilgi → Yine de çalıştır). macOS'ta Sistem Ayarları → Gizlilik ve Güvenlik bölümünden izin vermeniz gerekir. Her sürümde, indirdiğiniz dosyayı karşılaştırabileceğiniz bir `SHA256SUMS.txt` bulunur. Windows için [SignPath Foundation](https://signpath.org/)'ın ücretsiz imzasına başvuruyoruz. Dosyaları kimin derleyip onayladığı [Code signing policy](CODE_SIGNING_POLICY.md) sayfasında yazar.

## Birden çok kişi ve telefon için

Docker ile Neu-Rechnung, herkesin tarayıcıdan kullandığı bir sunucu olur. [Tek dosya](packaging/docker/compose.yaml), tek komut:

```sh
docker compose up -d
```

![Telefonda Neu-Rechnung: genel bakış, belge fotoğrafı, çalışma süresi](docs/images/tr-telefon.png)

- **Roller:** İşletme sahibi, muhasebe, ofis, çalışan, mali müşavir, vergi denetimi veya kendi rolünüz. Fatura kesme yetkisi olmayan, taslağı onaya gönderir.
- **Telefon:** Ana ekrana ekleyin, belge fotoğrafı çekin, süre girin. Bağlantı yokken de olur.
- **PostgreSQL** birlikte gelir ve kendini kurar. Sertifika, günlük yedek ve denetim kendiliğinden çalışır.
- **Taşınma** tek dosyayla olur, bilgisayardan sunucuya ve geri.

**Sunucu beta aşamasındadır.** Bağımsız bir güvenlik incelemesi henüz yapılmadı. Onu kendi ağınızda veya bir VPN arkasında çalıştırın, internete açık bırakmayın.

Nakit kasa sunucuda yoktur, yalnızca bilgisayara kurulan programdadır. Ayrıntılar [sunucu kılavuzunda](docs/server.md) (Almanca).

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
Fatura, teklif, ihtar, gider, EÜR hazırlığı ve KDV ön beyanının rakamları için evet. Havale, maaş bordrosu ve mağazalardan indirilen telefon uygulaması burada yoktur.

**Nakit ödeme alabilir miyim?**
Evet. Ara sıra alıyorsanız elle makbuz yazar, programdaki kasa defterine işlersiniz. Tezgâhta satış yapıp fişi programa yazdırıyorsanız TSE’li kasa gerekir. 2028’den itibaren yıllık toplam cirosu 100.000 avroyu aşan birçok işletme için elektronik kasa [zorunlu oluyor](https://www.haufe.de/steuern/gesetzgebung-politik/gesetz-zur-einfuehrung-einer-kassenpflicht_168_691756.html).

**§ 19 UStG'ye göre Kleinunternehmer'e uygun mu?**
Evet. Kurulumda bir kutuyu işaretlemeniz yeter; program faturayı KDV'siz keser ve yasanın istediği notu ekler.

**Programın GoBD sertifikası var mı?**
Hayır. Kesilen belgeler değiştirilmeye karşı kilitlidir ve kayıt defteri müdahaleyi belli eder. Aylar kapatılabilir, işlem belgesini (Verfahrensdokumentation) program sizin için doldurur. İş akışınızın GoBD'ye uyması size de bağlıdır. Bunun resmi bir sertifikası yoktur.

**Aynı anda birden çok kişi çalışabilir mi?**
Evet, [kendi sunucunuzla](docs/server.md). Herkesin bir hesabı ve rolü vardır, değişiklikleri herkes hemen görür. Bilgisayara kurulan program tek kişi içindir.

**Verilerimi istediğimde dışarı alabilir miyim?**
Evet. Bütün belgeler ZIP arşivi, kayıtlar DATEV dosyası, özetler CSV olarak alınır. Veritabanı sıradan bir SQLite dosyasıdır, sunucuda isterseniz PostgreSQL.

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

- Kullanım verisi toplanmaz. Program yalnızca kendi posta sunucunuza ve, siz açarsanız, kendi bulut deponuza, kasanın TSE’sine, kart cihazına, bankanıza, ELSTER’e ve online mağazalarınıza bağlanır. Buna günde iki kez GitHub’a sorulan yeni sürüm sorusu eklenir. Bu sorguda kimliğiniz veya verileriniz bulunmaz, isterseniz kapatırsınız. Ağınızda cihaz aramasını yalnızca siz düğmeye basınca yapar.
- E-posta parolalarını işletim sistemi şifreler. Yalnızca o bilgisayarda geçerlidirler, başka bilgisayara geçince yeniden girilmeleri gerekir.
- Kesilen belgeler, ödemeler ve gelen dosyalar değiştirmeye ve silmeye karşı kilitlidir. Zincirleme kayıt, veritabanına yapılan müdahaleyi belli eder. Program bunu haftada bir yeniden hesaplar ve eski bir veritabanı konulduğunda uyarır.
- **Yedek almak sizin sorumluluğunuzdadır.** Ayarlar → Yedekleme bölümünde ikinci bir diskte klasör seçin, her gün otomatik kopya alınır. İsterseniz aynı yerden buluta yedeklemeyi kurun: veriler yüklenmeden önce AES-256 ile şifrelenir, anahtar sizde kalır. Kurtarma dosyası olmadan yedeği kimse açamaz, bu yüzden onu bilgisayardan ayrı bir yerde saklayın.
- Yeni sürüm veritabanını dönüştürürse eski hâli 30 gün boyunca `Vor dem Update` klasöründe kalır.

Neyin saklandığı, verilerin bilgisayardan ne zaman çıktığı ve nasıl silindiği [Gizlilik](PRIVACY.tr.md) sayfasında ayrıntılı yazar. [Verfahrensdokumentation](docs/verfahrensdokumentation.md) (işlem belgesi) için Almanca bir taslak da var.

## Sınırlar

Programa güvenmeden önce bu maddeleri okuyun.

- Program vergi danışmanlığı yerine geçmez ve GoBD sertifikası yoktur. Yasal durum 25.12.2026 tarihine göre işlendi. İş akışınızı bir Steuerberater'e kontrol ettirin.
- **Kasa, TSE’ler, kart cihazları ve para çekmecesi şimdiye kadar yalnızca taklitlerle denendi, gerçek cihaz ya da erişimle değil.** Önce ayrı bir deneme firmasında, fiskaly’de test anahtarıyla ya da Epson’un geliştirici TSE’siyle deneyin, gerçek nakit işlemeden önce kurulumu ve dışa aktarmayı mali müşavirinize gösterin. DSFinV-K dosyaları yayımlanmış tanıma göre kontrol edildi, vergi idaresinin denetim yazılımıyla değil. 2029’dan itibaren tutulan kayıtlar için daha yeni bir sürüm zorunludur.
- **Online mağaza bağlantıları şimdiye kadar yalnızca taklitlerle denendi, gerçek mağaza ve hesapla değil.** xt:Commerce, modified ve osCommerce dosyası gerçek PHP (5.6–8.4) ile MySQL ve MariaDB üzerinde çalıştırıldı, ama tablolar bizim hazırladığımız tablolardı. Az sayıda siparişle başlayın ve “Faturaları kendiliğinden kes” seçeneğini önce kapalı bırakın.
- **Hesap sorgulama (FinTS) şimdiye kadar yalnızca taklit bir bankayla denendi, gerçek bir bankayla değil.** İlk hareketleri bankanızın hesap özetiyle karşılaştırın.
- **KDV ön beyanı gerçek bir gönderimle henüz denenmedi.** Kendi geliştirici erişiminiz yoksa program hiçbir şey göndermez; Mein ELSTER’e yükleyeceğiniz dosyayı hazırlar, orada kontrol edip siz gönderirsiniz. Doğrudan gönderim şimdiye kadar yalnızca taklit bir ERiC ile sınandı. Orada önce “Yalnızca dene” seçeneğini açın ve ilk seferde her rakamı karşılaştırın. ARM işlemcili Linux bilgisayarlar için ERiC yoktur.
- **Kasa defteri yazarkasanın yerini tutmaz.** Kâğıtta zaten yazdığınız kaydı devralır, bu yüzden kendisi makbuz yazdırmaz. İşletmenize yetip yetmediğini mali müşavirinize sorun.
- DATEV dosyası, yayımlanmış biçim tanımına (EXTF 700) göre üretilir. Kestiğiniz faturaları içerir; § 14 Abs. 2 UStG Gutschrift belgeleri ve gelen faturalar içinde yoktur. İlk gerçek kullanımdan önce mali müşavirinizle deneme aktarımı yapın.
- Kurulan program tek kişi ve tek bilgisayar içindir. Birden çok kişi için [sunucu](docs/server.md) vardır. **Sunucu beta aşamasındadır.** PostgreSQL dahil kendiliğinden sınanır. Bağımsız bir güvenlik incelemesi henüz yapılmadı, günlük işte ve çeşitli telefonlarda da denenmedi. Kasa, kart cihazı ve para çekmecesi orada yoktur.
- Her sürüm macOS ve Linux’ta otomatik olarak kurulur, açılır ve bir e-faturayla denenir. Günlük kullanımda ise oralarda henüz az denendi.

<details>
<summary>Diğer sınırların tamamı</summary>

- Microsoft 365 ve Outlook.com, parolayla posta almaya izin vermez. Bu faturaları dosya olarak kaydedip gelen kutusuna sürükleyin.
- Gelir ve gider özeti vergi beyannamesi değildir, bilançonun yerini de tutmaz. Satır numaraları 2025 ve 2026 formlarına göredir. Şirket aracının özel kullanımı, karşılıklar ve özel amortismanlar yoktur.
- Hesap sorgulama, PIN ve TAN ile FinTS sunan Alman bankalarıyla çalışır. Bazılarının adresini program bilir, diğerlerininki bankanın sitesinde yazar. Kredi kartı, menkul kıymet ve döviz hesapları alınmaz. CSV dosyalarını program sütunlarından tanır; bu, hazırladığımız örneklerle sınandı, her bankanın gerçek dosyasıyla değil.
- Fotoğraftaki yazıyı program okumaz. Giderler henüz DATEV dosyasında yoktur.
- Programla nakit satış yapıp fiş yazdırmak yalnızca sertifikalı bir güvenlik modülüyle (TSE) yapılabilir, [§ 146a AO](https://www.gesetze-im-internet.de/ao_1977/__146a.html) bunu şart koşar. Program iki yolu destekler: Epson TSE ve fiskaly’nin bulut TSE’si. fiskaly ile ücretli sözleşmeyi siz yaparsınız. Epson’un USB belleği bilgisayara takılır ve Epson’un Windows sürücüsünü ister. Ağ bağlantılı Epson fiş yazıcılarında microSD sürümü çalışır. Swissbit ve Diebold Nixdorf TSE’leri, arabirimleri açık olmadığı için çalışmaz.
- Kart cihazı ağa bağlı olmalı ve kasalar için ZVT arabirimini sunmalıdır, bunu ödeme kuruluşunuz açar. SumUp Solo da çalışır. Yalnızca seri ya da USB kablosu olan cihazlar desteklenmez.
- Para çekmecesi fiş yazıcısına bağlı olmalıdır. Kendi USB bağlantısı olan çekmeceler çalışmaz.
- Shopify, Dev Dashboard’da kendi uygulamanızı ister, adımlar programda yazılıdır. Son 60 günün siparişlerini verir. İş müşterisinin vergi numarası (USt-IdNr.) yalnızca müşteri kaydında ya da firma konumunda yazılıysa gelir.
- Amazon’dan otomatik alma için “Profesyonel” satıcı hesabı ve ad ile adresler için Amazon’un onayı gerekir. Kararı Amazon verir ve başka koşulların yanında şifreli disk [ister](https://developer.amazonservices.com/policy-update-for-sp-api). Faturaları sizin yerinize Amazon kesiyorsa (KDV hesaplama hizmeti) bu modülü kullanmayın, yoksa iki fatura oluşur.
- İadelerde Amazon yalnızca kendi kayıtlarını bildirir. Program tutarı önerir, siz onaylarsınız. İade faturaları Amazon’a yüklenmez.
- Gambio için Gambio yönetiminden bir API-Token gerekir. xt:Commerce, modified ve osCommerce için mağazada HTTPS olmalı ve mağazanın dosyalarına erişebilmelisiniz. Bu mağazalar iadeleri ayrı bildirmez: sipariş küçülürse program iade faturası önerir. Nakit veya elden teslim siparişleri yalnızca gösterir.
- Mağaza ödemeleri ve kesintileri banka hesabıyla eşleştirilmez, mağazalara stok bildirilmez. Siparişler, program o firmayla açıkken alınır.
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

[Apache-2.0](LICENSE). Kullanılan üçüncü taraf kitaplıkların hepsi de açık kaynaktır. Lisanslarıyla birlikte [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) dosyasında yazar. Programı dağıtanlar [NOTICE](NOTICE) dosyasını korur.

Amazon, DATEV, Epson, Fakturama, fiskaly, Gambio, Lexware, modified, osCommerce, PayPal, Rechly, sevdesk, Shopify, SumUp, xt:Commerce, ELSTER, ZUGFeRD ve XRechnung adları kendi sahiplerine aittir. Bu projenin onlarla bağlantısı yoktur.

Powered by [Ubden®](https://www.ubden.com/)
