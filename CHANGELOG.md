# Änderungen / Yenilikler / Changes

## 0.4.0 (2026-12-28)

**Deutsch**

- **Kunden löschen:** Kunden ohne Belege lassen sich ganz löschen. Kunden mit Belegen verschwinden wie bisher nur aus der Liste, weil die Belege aufbewahrt werden müssen.
- **Aufgeräumte Oberfläche:** Menüs und Vorschlagslisten werden nicht mehr abgeschnitten und liegen immer über allem anderen. Auch in kleinen Fenstern überlappt und verrutscht nichts mehr, Beträge und Belegnummern bleiben in einer Zeile.
- **Meldungen** erscheinen auch über geöffneten Fenstern und verdecken keine Schaltflächen am unteren Rand.
- **Amtliche Prüfung mit freier Software:** Die unveränderten Prüfregeln der KoSIT laufen jetzt in einem quelloffenen Rechenwerk. Lange Rechnungen sind deutlich schneller geprüft.
- **Vorbereitet für den Microsoft Store:** Die Store-Version übernimmt beim ersten Start alle Daten der bisherigen Version. Danach arbeiten beide mit demselben Ordner, so wird keine Rechnungsnummer doppelt vergeben.

**Türkçe**

- **Müşteri silme:** belgesi olmayan müşteriler tamamen silinebilir. Belgesi olanlar, belgelerin saklanması gerektiği için eskisi gibi yalnızca listeden kalkar.
- **Düzenli arayüz:** menüler ve öneri listeleri artık kesilmez, her zaman en üstte durur. Küçük pencerelerde de hiçbir şey üst üste binmez veya kaymaz; tutarlar ve belge numaraları tek satırda kalır.
- **Bildirimler** açık pencerelerin de üstünde görünür ve alttaki düğmeleri örtmez.
- **Resmi doğrulama tamamen özgür yazılımla:** KoSIT'in değiştirilmemiş kuralları artık açık kaynaklı bir motorda çalışır. Uzun faturalar belirgin şekilde daha hızlı doğrulanır.
- **Microsoft Store için hazırlık:** Store sürümü ilk açılışta önceki sürümün bütün verilerini devralır. Bundan sonra ikisi de aynı klasörle çalışır, böylece hiçbir fatura numarası iki kez verilmez.

**English**

- **Delete customers:** customers without documents can be deleted completely. Customers with documents still only disappear from the list, because the documents have to be kept.
- **Tidier interface:** menus and suggestion lists are no longer cut off and always stay on top. Nothing overlaps or slips in small windows either; amounts and document numbers stay on one line.
- **Messages** also appear above open dialogs and do not cover the buttons at the bottom.
- **Official validation with free software:** the unmodified KoSIT rules now run in an open-source engine. Long invoices are checked much faster.
- **Ready for the Microsoft Store:** the Store version takes over all data of the previous version on the first start. From then on both work with the same folder, so no invoice number is used twice.

## 0.3.0 (2026-12-25)

**Deutsch**

- **Bankkonten:** beliebig viele Konten, das aus der Einrichtung ist der Standard. Auf jeder Rechnung wählbar, auf welches Konto der Kunde zahlt, bei jeder Zahlung steht, wo sie einging. Auch PayPal und Kreditkarte.
- **Kassenbuch** für Betriebe, die ab und zu Bargeld annehmen: Bestand, Zahlungen, Ausgaben, Einzahlung bei der Bank, Zählung, PDF. Zuschaltbar.
- **Umsatzsteuer-Voranmeldung:** Kennzahlen, Frist und die Datei zum Hochladen in Mein ELSTER.
- **Onlineshops:** Gambio, xt:Commerce, modified und osCommerce.
- Sicherung in der Cloud: Reißt die Verbindung kurz ab, versucht es das Programm noch einmal, statt einen Fehler zu melden.
- macOS: ⌘Q beendet das Programm beim ersten Mal.

**Türkçe**

- **Banka hesapları:** istediğiniz kadar hesap; ilk kurulumda yazdığınız hesap varsayılandır. Müşterinin hangi hesaba ödeyeceğini her faturada seçebilirsiniz, her ödemede paranın nereye geldiği yazar. PayPal ve kredi kartı da eklenir.
- **Kasa defteri:** ara sıra nakit alan işletmeler için bakiye, ödeme, gider, bankaya yatırma, sayım ve PDF. İsteğe bağlı açılır.
- **KDV ön beyanı:** rakamlar, son gün ve Mein ELSTER’e yüklenecek dosya.
- **Online mağazalar:** Gambio, xt:Commerce, modified ve osCommerce.
- Buluta yedekleme: bağlantı kısa süre koparsa program hata vermek yerine bir kez daha dener.
- macOS: ⌘Q programı ilk basışta kapatır.

**English**

- **Bank accounts:** any number of accounts, the one from the setup is the default. Choose on every invoice which account the customer pays to; every payment shows where it arrived. PayPal and credit cards too.
- **Cash book** for businesses that take cash now and then: balance, payments, expenses, bank deposits, counting, PDF. Optional.
- **Advance VAT return:** figures, deadline and the file to upload in Mein ELSTER.
- **Online shops:** Gambio, xt:Commerce, modified and osCommerce.
- Cloud backup: if the connection drops for a moment, the app tries again instead of reporting an error.
- macOS: ⌘Q quits the app the first time.

## 0.2.1 (2026-12-25)

**Deutsch**

- Das erste Update, das von selbst kommt. An der Bedienung ändert sich nichts.
- Jede Version wird jetzt auf frischen Rechnern unter Windows, macOS und Linux installiert, gestartet und mit einer E-Rechnung geprüft.

**Türkçe**

- Kendiliğinden gelen ilk güncelleme. Kullanımda değişen bir şey yok.
- Her sürüm artık Windows, macOS ve Linux’ta temiz bilgisayarlara kuruluyor, açılıyor ve bir e-fatura kesilerek deneniyor.

**English**

- The first update that arrives by itself. Nothing changes in how you use the app.
- Every version is now installed and started on clean Windows, macOS and Linux machines and checked with an e-invoice.

## 0.2.0 (2026-12-25)

Erste öffentliche Version. Gebaut für Windows, macOS und Linux.

**Deutsch**

- E-Rechnungen als ZUGFeRD und XRechnung schreiben, prüfen, senden und empfangen
- Angebote, Mahnungen, wiederkehrende Rechnungen, Bank, Ausgaben, DATEV-Export
- Zuschaltbar: Schnellverkauf, Lager, Etiketten, Zeiten, Aufmaß, Kasse mit TSE, Kartengeräte, Shopify und Amazon
- Updates kommen ab jetzt von selbst (Windows und Linux)

Kasse, TSE, Kartengeräte und Onlineshops sind bisher nur mit Nachbauten geprüft. Bitte zuerst in einer Testfirma ausprobieren. Unter Windows erscheint beim ersten Installieren eine Warnung, weil die Datei noch nicht signiert ist: Weitere Informationen → Trotzdem ausführen.

**Türkçe**

- ZUGFeRD ve XRechnung e-faturaları kesme, doğrulama, gönderme ve alma
- Teklif, ihtar, tekrarlayan fatura, banka, gider ve DATEV dışa aktarma
- İsteğe bağlı: hızlı satış, stok, etiket, çalışma süresi, metraj, TSE’li kasa, kart cihazı, Shopify ve Amazon
- Güncellemeler artık kendiliğinden gelir (Windows ve Linux)

Kasa, TSE, kart cihazları ve mağazalar şimdiye kadar yalnızca taklitlerle denendi. Lütfen önce deneme firmasında deneyin. Dosya henüz imzalı olmadığı için Windows ilk kurulumda uyarı gösterir: Ek bilgi → Yine de çalıştır.

**English**

- Write, validate, send and receive e-invoices as ZUGFeRD and XRechnung
- Quotes, reminders, recurring invoices, bank, expenses, DATEV export
- Optional: quick sale, stock, labels, time tracking, measurements, cash register with TSE, card terminals, Shopify and Amazon
- From now on, updates install themselves (Windows and Linux)

The cash register, TSEs, card terminals and shops have only been tested against simulations so far. Please try them in a test company first. Windows shows a warning on the first installation because the file is not signed yet: More info → Run anyway.
