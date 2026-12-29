# Änderungen / Yenilikler / Changes

## 0.9.0 (2026-12-29)

**Deutsch**

- **Kein Barverkauf mehr am Tresen:** Die Kasse mit Bargeld, die TSE von Epson und fiskaly und die Kassenlade gibt es nicht mehr. Für Kassen gelten in Deutschland strenge Vorschriften (§ 146a AO). Neu-Rechnung ist ein Rechnungsprogramm und bleibt es.
- **Schnellverkauf** nimmt weiterhin Karte, GiroCode und Rechnung an, auch mit verbundenem Kartengerät.
- **Das Kassenbuch bleibt:** Geld von der Bank holen, Ausgaben bar bezahlen, handgeschriebene Quittungen eintragen. Es geht jetzt auch in Firmen, die früher die Kasse benutzt haben.
- **Haben Sie die Kasse benutzt?** Machen Sie vor dem Update mit Version 0.8.0 den Tagesabschluss, sichern Sie unter Kasse → Finanzamt den Export mit den Daten der TSE und legen Sie die Kasse dort still. Danach melden Sie sie über Mein ELSTER ab.
- **Alte Kassenbelege bleiben erhalten:** Belege, Tagesabschlüsse und der Export nach DSFinV-K stehen unter „DATEV und Archiv“. Was beim Update noch offen war, bekommt von selbst einen letzten Tagesabschluss.

**Türkçe**

- **Tezgâhta nakit satış kalktı:** Nakit kasa, Epson ve fiskaly TSE’si ve para çekmecesi artık yok. Almanya’da kasalar için sıkı kurallar geçerli (§ 146a AO). Neu-Rechnung bir fatura programıdır, öyle de kalacak.
- **Hızlı satış** kart, GiroCode ve faturayla devam ediyor, bağlı kart cihazıyla da.
- **Kasa defteri duruyor:** Bankadan para çekme, nakit gider ödeme, elle yazılan makbuzları işleme. Artık daha önce kasayı kullanan firmalarda da çalışıyor.
- **Kasayı kullandınız mı?** Güncellemeden önce 0.8.0 sürümünde gün sonunu alın, Kasa → Vergi dairesi altında TSE verileriyle dışa aktarmayı kaydedin ve kasayı orada kapatın. Sonra kaydını Mein ELSTER üzerinden sildirin.
- **Eski kasa fişleri duruyor:** Fişler, gün sonları ve DSFinV-K dışa aktarması “DATEV ve arşiv” sayfasında. Güncelleme sırasında açık kalan fişler kendiliğinden son bir gün sonuyla kapanır.

**English**

- **No more cash sales at the counter:** The cash register, the Epson and fiskaly TSE and the cash drawer are gone. Strict rules apply to cash registers in Germany (§ 146a AO). Neu-Rechnung is invoicing software and stays that way.
- **Quick sale** still takes card, GiroCode and invoice, also with a connected card terminal.
- **The cash book stays:** fetch money from the bank, pay expenses in cash, enter receipts written by hand. It now also works in companies that used the cash register before.
- **Did you use the cash register?** Before updating, do the daily closing in version 0.8.0, save the export with the TSE data under Cash register → Tax office and retire the register there. Then report it as out of use through Mein ELSTER.
- **Old receipts are kept:** receipts, daily closings and the DSFinV-K export are under “DATEV and archive”. Receipts still open at the update get one last daily closing by themselves.

## 0.8.0 (2026-12-29)

**Deutsch**

- **Neu-Rechnung als Server (Beta):** Mit Docker und PostgreSQL läuft das Programm auf Wunsch auf einem eigenen Server, und alle arbeiten im Browser. Eine Datei und ein Befehl genügen, Passwörter und Zertifikat entstehen von selbst. Die [Anleitung](https://github.com/ubden/neu-rechnung/blob/main/docs/server.md) führt durch alles. Für eine Person an einem Rechner ändert sich nichts.
- **Der Server ist Beta.** Eine unabhängige Sicherheitsprüfung gab es noch nicht. Betreiben Sie ihn im eigenen Netz oder hinter einem VPN, nicht offen im Internet.
- **Benutzer und Rollen** auf dem Server: Inhaber, Buchhaltung, Büro, Mitarbeit, Steuerberatung und Betriebsprüfung, dazu eigene Rollen. Wer nicht festschreiben darf, legt Entwürfe zur Freigabe vor. Das Protokoll nennt zu jedem Vorgang die Person.
- **Zu zweit am selben Entwurf:** Hat inzwischen jemand anderes gespeichert, geht nichts verloren. Sie laden den neuen Stand oder behalten Ihren als Kopie.
- **Fürs Handy:** Vom Server aus lässt sich Neu-Rechnung auf dem Startbildschirm ablegen. Belege fotografieren und Zeiten erfassen geht auch ohne Verbindung, gesendet wird später von selbst.
- **Umziehen** mit einer Datei, vom Rechner auf den Server und zurück. Am alten Ort ist danach alles gesperrt, damit keine Rechnungsnummer doppelt entsteht.
- **Verfahrensdokumentation:** beschreibt auf dem Server auch Benutzer, Rollen und Datenbank.
- **Kleine Fenster:** Rechnungsliste, Positionen und Fußleiste passen jetzt auch auf schmale Bildschirme.
- **Kontoabruf (FinTS, Beta):** Umsätze kommen auf Wunsch direkt von der Bank, auf Knopfdruck oder einmal am Tag. Freigegeben wird in der Banking-App, per photoTAN oder chipTAN. Das Programm liest nur, überweisen kann es nicht.
- **Kontoabruf einschalten:** Einstellungen → Bank und Kasse. Sie brauchen eine eigene, kostenlose Registrierungsnummer der Deutschen Kreditwirtschaft. Das Programm zeigt die Schritte und liefert den Text für den Antrag. Ohne Nummer ändert sich nichts.
- **Die PIN speichert das Programm nur,** wenn Sie den täglichen Abruf einschalten. Eine falsche PIN schickt es nie ein zweites Mal, damit Ihr Zugang nicht gesperrt wird.
- **Noch nicht mit einer echten Bank erprobt.** Kontoauszüge als Datei gehen weiterhin.
- **Direkt an ELSTER senden (Beta):** Voranmeldung, Berichtigung, Dauerfristverlängerung und Sondervorauszahlung gehen auf Wunsch aus dem Programm an das Finanzamt. ERiC, die Software der Steuerverwaltung, prüft vorher und zeigt die Vorschau. Gesendet wird mit Ihrem Zertifikat und Ihrer PIN.
- **Senden an ELSTER einschalten:** Einstellungen → Firma. Sie brauchen einen eigenen Entwicklerzugang bei ELSTER und laden ERiC selbst. Der Zugang ist für Hersteller von Software gedacht, ein Antrag kann abgelehnt werden. Die Datei für Mein ELSTER geht weiterhin und bleibt der empfohlene Weg.
- **Nichts geht doppelt hinaus:** Bricht die Verbindung beim Senden ab, sendet das Programm nicht von selbst noch einmal, sondern fragt Sie, ob die Meldung ankam. Transferticket und Protokoll bleiben unveränderbar gespeichert.
- **Noch nicht mit dem echten ELSTER erprobt.** Mit „Nur testen“ prüft ELSTER die Daten und verwirft sie danach.

**Türkçe**

- **Sunucu olarak Neu-Rechnung (beta):** Program isterseniz Docker ve PostgreSQL ile kendi sunucunuzda çalışır, herkes tarayıcıdan kullanır. Tek dosya ve tek komut yeter; parolalar ve sertifika kendiliğinden oluşur. [Kılavuz](https://github.com/ubden/neu-rechnung/blob/main/docs/server.md) (Almanca) her adımı anlatır. Tek bilgisayarda tek kişi için hiçbir şey değişmez.
- **Sunucu beta aşamasındadır.** Bağımsız bir güvenlik incelemesi henüz yapılmadı. Onu kendi ağınızda veya bir VPN arkasında çalıştırın, internete açık bırakmayın.
- **Kullanıcılar ve roller** sunucuda: işletme sahibi, muhasebe, ofis, çalışan, mali müşavir ve vergi denetimi, ayrıca kendi rolleriniz. Kesinleştirme yetkisi olmayan, taslağı onaya gönderir. Kayıt defteri her işlemi yapan kişiyi yazar.
- **Aynı taslakta iki kişi:** Bu arada başkası kaydettiyse hiçbir şey kaybolmaz. Yeni hâli yükler veya kendinizinkini kopya olarak saklarsınız.
- **Telefon için:** Sunucudaki Neu-Rechnung telefonun ana ekranına eklenir. Belge fotoğrafı ve süre kaydı bağlantı yokken de olur, sonra kendiliğinden gönderilir.
- **Taşınma** tek dosyayla, bilgisayardan sunucuya ve geri. Aynı fatura numarası iki kez oluşmasın diye eski yerde her şey kilitlenir.
- **Verfahrensdokumentation:** Sunucuda kullanıcıları, rolleri ve veritabanını da anlatır.
- **Küçük pencereler:** Fatura listesi, kalemler ve alt çubuk artık dar ekrana da sığar.
- **Hesap sorgulama (FinTS, beta):** Hareketler isterseniz doğrudan bankadan gelir, tek düğmeyle veya günde bir kez. Onay banka uygulamasında, photoTAN veya chipTAN ile verilir. Program yalnızca okur, para gönderemez.
- **Hesap sorgulamayı açmak için:** Ayarlar → Banka ve kasa. Alman bankalar birliğinden kendi adınıza ücretsiz bir kayıt numarası gerekir. Program adımları gösterir ve başvuru metnini hazır verir. Numara yoksa hiçbir şey değişmez.
- **PIN yalnızca** günlük alışı açarsanız saklanır. Erişiminiz kilitlenmesin diye program yanlış PIN’i ikinci kez göndermez.
- **Gerçek bir bankayla henüz denenmedi.** Dosyadan hesap özeti almak eskisi gibi çalışır.
- **ELSTER’e doğrudan gönderim (beta):** Ön beyan, düzeltme, sürekli ek süre ve özel ön ödeme isterseniz programın içinden vergi dairesine gider. Vergi idaresinin yazılımı ERiC önce denetler ve önizlemeyi gösterir. Gönderim sertifikanız ve PIN’inizle yapılır.
- **ELSTER gönderimini açmak için:** Ayarlar → Firma. ELSTER’de kendi geliştirici erişiminiz gerekir, ERiC’i de kendiniz indirirsiniz. Bu erişim yazılım üreticileri içindir, başvuru reddedilebilir. Mein ELSTER’e dosya yüklemek eskisi gibi çalışır ve önerilen yoldur.
- **Hiçbir beyan iki kez gitmez:** Gönderim sırasında bağlantı koparsa program kendiliğinden yeniden göndermez, beyanın ulaşıp ulaşmadığını size sorar. Aktarım numarası ve protokol değiştirilemez biçimde saklanır.
- **Gerçek ELSTER ile henüz denenmedi.** “Yalnızca dene” açıkken ELSTER verileri denetler ve sonra atar.

**English**

- **Neu-Rechnung as a server (beta):** with Docker and PostgreSQL the app can run on your own server, and everyone works in the browser. One file and one command are enough, passwords and certificate are created automatically. The [guide](https://github.com/ubden/neu-rechnung/blob/main/docs/server.md) (in German) covers every step. Nothing changes for one person on one computer.
- **The server is beta.** It has not had an independent security review yet. Run it in your own network or behind a VPN, not openly on the internet.
- **Users and roles** on the server: owner, accounting, office, staff, tax adviser and tax audit, plus roles of your own. Anyone who may not finalise submits drafts for approval. The log names the person for every action.
- **Two people on one draft:** if someone else has saved in the meantime, nothing is lost. You load the new state or keep yours as a copy.
- **For your phone:** Neu-Rechnung on a server can be put on the home screen. Photographing receipts and recording time also works without a connection, everything is sent later by itself.
- **Moving** takes one file, from the computer to the server and back. The old place is locked afterwards, so no invoice number is used twice.
- **Procedure documentation:** on the server it also describes users, roles and the database.
- **Small windows:** invoice list, items and bottom bar now fit narrow screens too.
- **Bank connection (FinTS, beta):** transactions can come straight from your German bank, at the push of a button or once a day. You approve in the banking app or with photoTAN or chipTAN. The app only reads and cannot transfer money.
- **Switching on the bank connection:** Settings → Bank and cash. You need your own free registration number from the German banking industry committee. The app shows the steps and provides the text for the application. Without a number nothing changes.
- **The PIN is stored only** if you switch on the daily fetch. The app never sends a wrong PIN a second time, so your access is not locked.
- **Not tried with a real bank yet.** Statement files still work.
- **Filing directly with ELSTER (beta):** VAT returns, corrections, the permanent extension and the special prepayment can go to the tax office from within the app. ERiC, the tax administration’s software, checks first and shows a preview. You send with your certificate and PIN.
- **Switching on filing with ELSTER:** Settings → Company. You need your own developer access at ELSTER and download ERiC yourself. The access is meant for software makers, and an application may be declined. The file for Mein ELSTER still works and remains the recommended way.
- **Nothing goes out twice:** if the connection breaks while sending, the app does not send again by itself but asks you whether the return arrived. Transfer ticket and protocol are kept unchangeably.
- **Not tried with the real ELSTER yet.** With “Test only”, ELSTER checks the data and then discards it.
## 0.5.0 (2026-12-28)

**Deutsch**

- **Ordnung und Nachweise:** Unter „DATEV und Archiv“ zeigen vier Zeilen, was bei einer Betriebsprüfung zählt: Protokoll, Sicherung, Verfahrensdokumentation und Monatsabschluss. Jede Zeile hat einen Knopf.
- **Monat abschließen:** Danach ändert sich in diesen Monaten nichts mehr. Korrekturen speichert das Programm als Gegenbuchung, Nachgereichtes kennzeichnet es als nacherfasst. Nach der Umsatzsteuer-Voranmeldung schlägt es den Abschluss vor.
- **Verfahrensdokumentation:** Das Programm füllt sie aus Ihren Einstellungen aus und fragt nur, was es nicht wissen kann. Jede Fassung bleibt als PDF gespeichert. Ändert sich etwas Wichtiges, schlägt es eine neue vor.
- **Archiv für die Betriebsprüfung:** jetzt mit allen Listen, Stammdaten und Änderungen, dazu eine index.xml nach dem Beschreibungsstandard der Finanzverwaltung.
- **Mehr im Protokoll:** Änderungen an Firma, Kunden, Artikeln, Vorlagen und Einstellungen stehen mit dem Stand davor und danach darin. Passwörter nie. Löschen Sie einen Kunden, verschwindet auch sein Verlauf.
- **Prüfung von selbst:** Einmal in der Woche rechnet das Programm Protokoll und Dateien nach. Es meldet sich auch, wenn eine ältere Datenbank eingesetzt oder die Uhr des Rechners zurückgestellt wurde.

**Türkçe**

- **Kayıt düzeni ve belgeler:** “DATEV ve arşiv” sayfasında dört satır, vergi denetiminde önemli olanları gösterir: kayıt defteri, yedek, Verfahrensdokumentation ve ay kapatma. Her satırda tek düğme vardır.
- **Ay kapatma:** Bundan sonra o aylarda hiçbir şey değişmez. Program düzeltmeleri karşı kayıt olarak saklar, sonradan gelenleri işaretler. KDV ön beyanından sonra kapatmayı kendisi önerir.
- **Verfahrensdokumentation:** Program bu belgeyi ayarlarınızdan doldurur, yalnızca bilemeyeceği şeyleri sorar. Her sürüm PDF olarak saklanır. Önemli bir şey değişince yeni sürüm önerir.
- **Vergi denetimi arşivi:** Artık bütün listeleri, ana verileri ve değişiklikleri içerir. Ayrıca maliyenin tanımlama standardına göre bir index.xml vardır.
- **Daha eksiksiz kayıt:** Firma, müşteri, ürün, şablon ve ayar değişiklikleri önceki ve sonraki hâliyle kaydedilir. Parolalar hiçbir zaman kaydedilmez. Bir müşteriyi silerseniz geçmişi de silinir.
- **Kendiliğinden denetim:** Program haftada bir kayıt defterini ve dosyaları yeniden hesaplar. Eski bir veritabanı konulduğunda veya bilgisayarın saati geri alındığında da uyarır.

**English**

- **Records in order:** four lines under “DATEV and archive” show what matters in a tax audit: log, backup, procedure documentation and month closing. Each line has one button.
- **Close a month:** after that nothing changes in these months any more. The app stores corrections as counter entries and marks anything added later. After the VAT return it suggests closing.
- **Procedure documentation:** the app fills in this German document from your settings and asks only what it cannot know. Every version is kept as a PDF. If something important changes, it suggests a new one.
- **Archive for a tax audit:** now with all lists, master data and changes, plus an index.xml following the description standard of the German tax authorities.
- **More in the log:** changes to company, customers, products, templates and settings are kept with their state before and after. Passwords never are. If you delete a customer, their history goes too.
- **Checks itself:** once a week the app recalculates the log and the files. It also tells you if an older database was put in place or the computer's clock was set back.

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
