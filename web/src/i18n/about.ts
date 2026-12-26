import type { Lang } from './LanguageProvider';

/** "What is Baton?": for somebody who knows nothing about the study. Plain words, no statistics. */
const tr = {
  tab: 'Baton nedir?',
  invite: 'İlk kez mi açıyorsunuz? Baton’un ne olduğunu, neyi ölçtüğünü ve ne işe yarayacağını iki dakikada okuyun.',
  inviteGo: 'Baton nedir?',
  lead: 'Baton, hemşirelerle yapılacak bir araştırmanın uygulamasıdır. Tek bir soruya cevap arar:',
  question: 'Hemşireye ekranda bir uyarı gösterirsek daha doğru karar mı verir, yoksa uyarı yanlışsa ona kanar mı?',
  secret: 'Bu sayfa araştırma ekibi içindir. Hemşireler çalışmayı bitirmeden okumasın: aşağıda onlara baştan söylenmeyen bir bilgi var.',

  contentsTitle: 'İçindekiler',
  problemTitle: 'Sorun ne?',
  problem: [
    'Hastanede yatan birinin durumu çoğu zaman birden değil, saatler içinde bozulur. Hemşire düzenli olarak nabız, tansiyon, solunum ve ateş gibi değerleri ölçer. Bu değerler tek bir puana çevrilir. Puanın adı NEWS2: ne kadar yüksekse tehlike o kadar büyüktür.',
    'Ama puan her şeyi görmez. Bazen önceki hemşire “bu hasta içime sinmiyor” der. Bazen de bir yapay zekâ programı “risk var” diye uyarır.',
    'Bu uyarılar doğruysa hayat kurtarabilir. Yanlışsa hemşireyi yanlış karara götürebilir. Baton ikisini de ölçer.',
  ],

  screensTitle: 'Üç ekranı karşılaştırıyoruz',
  screensNote: 'Hasta bilgileri her ekranda aynı biçimde durur. Değişen tek şey, yanındaki ek uyarıdır.',
  screens: [
    { name: 'Yalnız puan', cue: null, level: 0, note: 'Ek uyarı yok. Öbür iki ekranı bununla karşılaştırırız.' },
    { name: 'Puan ve meslektaşın endişesi', cue: 'Önceki hemşirenin endişesi', word: 'Belirgin endişe', level: 2, note: 'Önceki vardiyadaki hemşirenin bıraktığı not.' },
    { name: 'Puan ve yapay zekâ uyarısı', cue: 'Yapay zekâ uyarısı', word: 'Orta risk', level: 2, note: 'Bilgisayardan geliyormuş gibi görünen uyarı.' },
  ],
  written: 'Hastaların hepsi uydurmadır. Endişe notlarını da yapay zekâ uyarılarını da araştırma ekibi hazırladı; deney sırasında çalışan bir yapay zekâ yoktur.',

  stepsTitle: 'Bir hemşire ne yapar?',
  steps: (cases: number) => [
    'Adını değil, kendisine verilen kodu kullanır. Beş kısa soruyu cevaplar ve alıştırma yapar.',
    `Sırayla ${cases} uydurma hastaya bakar. Üç ekranı da görür.`,
    'Her hasta için bir karar seçer: “Doktoru çağır”, “Daha sık ölç” ya da “Plana göre devam et”.',
    'Hasta için ne kadar endişelendiğini ve kararından ne kadar emin olduğunu işaretler.',
    'Sonunda ekranların kolaylığı ve yorgunluğu hakkında kısa sorular gelir.',
  ],

  trickTitle: 'Püf noktası: uyarıların yarısı bilerek yanlış',
  trick: [
    'Uyarılar hep doğru olsaydı, uyarıya her uyan doğru cevap verirdi. O zaman hemşirenin kendisi mi düşündü, yoksa ekrana mı uydu, anlayamazdık.',
    'Hemşireye bunu baştan söylemeyiz, çünkü bilirse kararı değişir. Çalışmanın sonunda açıklarız; isterse cevaplarını sildirir.',
  ],

  keyTitle: 'Doğru cevabı kim belirliyor?',
  key: 'Deneyimli hemşire ve hekimler. Her hastaya üç uzman birbirinden habersiz bakar. Doğru cevap, onların uzlaştığı karardır.',

  readTitle: 'Sonuç nasıl okunur?',
  readNote: 'Aşağıdaki sayılar uydurmadır, yalnız okumayı göstermek içindir. Her çubuk, 100 karardan kaçının doğru olduğunu anlatır.',
  bars: [
    { name: 'Uyarı yok', value: 62 },
    { name: 'Meslektaş uyardı, haklıydı', value: 84 },
    { name: 'Meslektaş uyardı, yanılıyordu', value: 42 },
    { name: 'Yapay zekâ uyardı, haklıydı', value: 83 },
    { name: 'Yapay zekâ uyardı, yanılıyordu', value: 46 },
  ],
  percent: (n: number) => `%${n}`,
  read: 'Gerçekte böyle çıksaydı şunu derdik: doğru uyarı hemşireye yardım ediyor (62’den 84’e çıkmış), yanlış uyarı ise onu yanıltıyor (62’den 42’ye düşmüş).',

  aimTitle: 'Sonunda ne işe yarayacak?',
  aim: [
    'Bir hastane ekranına uyarı koymadan önce, uyarının ne zaman yardım ettiğini ve ne zaman zarar verdiğini sayılarla göstermek.',
    'Meslektaşın endişesi ile yapay zekânın uyarısını aynı şartlarda karşılaştırmak.',
    'Sonuçları bir makaleyle paylaşmak. Sonuç beklediğimiz gibi çıkmasa da yazılır.',
  ],

  notTitle: 'Ne değildir?',
  not: (online: boolean) => [
    'Tıbbi cihaz değildir, gerçek hastada kullanılmaz.',
    'Hemşirelere not veren bir sınav değildir. Ölçtüğümüz kişiler değil, ekranlardır.',
    `İçinde gerçek hasta bilgisi yoktur, hemşirelerin adı da yazılmaz. ${online ? 'Cevapları yalnız araştırma ekibi görür.' : 'Cevaplar yalnız bu bilgisayarda durur.'}`,
  ],

  sourcesTitle: 'Neyi nereden aldık?',
  sourcesNote: 'Ekranda ve anketlerde kullanılan her şeyin kaynağı.',
  sources: [
    { what: 'NEWS2 skoru', cite: 'Royal College of Physicians. National Early Warning Score (NEWS) 2: Standardising the assessment of acute-illness severity in the NHS. Londra: RCP; 2017. Puanlar bu tablodan aynen hesaplanır.' },
    { what: 'Kullanım kolaylığı anketi (SUS, 10 madde)', cite: 'Brooke J. SUS: a “quick and dirty” usability scale. Jordan PW ve ark. (ed.), Usability Evaluation in Industry. Londra: Taylor & Francis; 1996. s. 189–194.' },
    { what: 'SUS’un Türkçe formu', cite: 'Demirkol D, Şeneler Ç. Uşak Üniversitesi Sosyal Bilimler Dergisi. 2018;11(3):237–253 (Ek Tablo A2). Maddeler ve ölçek uçları kelimesi kelimesine alındı, değiştirilmedi.' },
    { what: 'İş yükü anketi (NASA-TLX, 6 kaydırıcı, ağırlıksız ham puan)', cite: 'Hart SG, Staveland LE. Development of NASA-TLX (Task Load Index): results of empirical and theoretical research. Advances in Psychology. 1988;52:139–183. Ham puan: Hart SG. NASA-Task Load Index (NASA-TLX); 20 years later. Proceedings of the Human Factors and Ergonomics Society Annual Meeting. 2006;50(9):904–908.' },
    { what: 'NASA-TLX’in Türkçe metni', cite: 'Şimdilik geçici çeviridir. Hemşirelerde geçerliği gösterilmiş Türkçe uyarlama: Sönmez B, Oğuz Z, Kutlu L, Yıldırım A. Determination of nurses’ mental workloads using subjective methods. Journal of Clinical Nursing. 2017;26(3–4):514–523. doi:10.1111/jocn.13476. Maddeler yazarlarından alınınca bu metin yerine konacak.' },
    { what: '“Şimdi ne yaparsınız?” (3 seçenek)', cite: 'Bu çalışma için yazıldı. Dayandığı mantık: NEWS2 rehberinde puan yükseldikçe daha sık ölçülür ve hekime haber verilir (Royal College of Physicians, 2017). Doğru cevabı uzmanlar belirler.' },
    { what: '“Bu hasta için ne kadar endişelisiniz?” (0–10)', cite: 'Bu çalışma için yazıldı. Benzer örnek, hemşirenin endişesini tek soruyla ve 5 basamakta soran Worry Factor: Romero-Brufau S, Gaines K, Nicolas CT, Johnson MG, Hickman J, Huddleston JM. The fifth vital sign? Nurse worry predicts inpatient deterioration within 24 hours. JAMIA Open. 2019;2(4):465–470. doi:10.1093/jamiaopen/ooz033.' },
    { what: '“Ne kadar eminsiniz?” (1–5)', cite: 'Bu çalışma için yazıldı. Benzer örnek, hemşirelerin her karardan sonra ne kadar emin olduğunu 0–100 arasında puanladığı çalışma: Yang H, Thompson C, Bland M. The effect of clinical experience, judgment task difficulty and time pressure on nurses’ confidence calibration in a high fidelity clinical simulation. BMC Medical Informatics and Decision Making. 2012;12:113. doi:10.1186/1472-6947-12-113.' },
    { what: 'Katılımcı soruları ve ekran karşılaştırması', cite: 'Beş tanıtıcı soru ve ekranları sıralama soruları bu çalışma için yazıldı.' },
    { what: 'Bu çalışma için yazılan soruların geçerliği', cite: 'Henüz gösterilmedi. Benzer örnekler yalnız dayanaktır, onların geçerliği bu sorulara geçmez. Sorular uzman görüşüyle son hâlini alacak.' },
    { what: 'Vakalar', cite: 'Uydurmadır, gerçek hasta değildir. Her vakanın doğru cevabını uzmanlar belirler (Uzmanlar sekmesi).' },
    { what: 'Analiz (R)', cite: 'Karışık etkili modeller: lme4 (Bates D, Mächler M, Bolker B, Walker S. Journal of Statistical Software. 2015;67(1):1–48), lmerTest (Kuznetsova A, Brockhoff PB, Christensen RHB. Journal of Statistical Software. 2017;82(13):1–26), glmmTMB (Brooks ME ve ark. The R Journal. 2017;9(2):378–400), sıralı cevaplar için ordinal (Christensen RHB), karşılaştırmalar için emmeans (Lenth RV), model kontrolü için DHARMa (Hartig F). Çoklu test düzeltmesi: Holm S. A simple sequentially rejective multiple test procedure. Scandinavian Journal of Statistics. 1979;6(2):65–70.' },
  ],

  nextTitle: 'Şimdi ne yapılacak?',
  next: (target: number) => [
    { tab: 'experts' as const, go: 'Uzmanlar', text: 'Uzmanlar doğru cevapları belirler. Hemşirelerden önce bitmelidir.' },
    { tab: 'people' as const, go: 'Katılımcılar', text: `Gerekli onaylar alındıktan sonra hemşireler katılır. Hedef ${target} kişi.` },
    { tab: 'report' as const, go: 'Rapor', text: 'Tek düğmeyle analiz yapılır, sonuç Türkçe yorumuyla çıkar. İsteyen bütün cevapları CSV dosyası olarak indirip RStudio’da kendisi de inceler.' },
  ],
  guide: 'Adım adım kullanım için araştırmacı kılavuzu',
};

const en: typeof tr = {
  tab: 'What is Baton?',
  invite: 'First time here? Read in two minutes what Baton is, what it measures and what it is for.',
  inviteGo: 'What is Baton?',
  lead: 'Baton is the app of a study with nurses. It looks for the answer to one question:',
  question: 'If the screen shows a nurse an alert, do they decide better, or are they misled when the alert is wrong?',
  secret: 'This page is for the research team. Nurses should not read it before they have finished: it holds something they are not told at the start.',

  contentsTitle: 'Contents',
  problemTitle: 'What is the problem?',
  problem: [
    'A patient in hospital usually gets worse over hours, not all at once. The nurse regularly measures the pulse, blood pressure, breathing, temperature and more. These values are turned into one score, called NEWS2: the higher it is, the greater the danger.',
    'But the score does not see everything. Sometimes the previous nurse says “something about this patient worries me”. Sometimes an AI program warns that there is a risk.',
    'When such an alert is right it can save a life. When it is wrong it can lead the nurse to a wrong decision. Baton measures both.',
  ],

  screensTitle: 'We compare three screens',
  screensNote: 'The patient is shown in the same way on every screen. The only thing that changes is the extra alert beside it.',
  screens: [
    { name: 'Score only', cue: null, level: 0, note: 'No extra alert. The other two are compared with this one.' },
    { name: 'Score and a colleague’s concern', cue: 'Previous nurse’s concern', word: 'Clear concern', level: 2, note: 'A note left by the nurse of the shift before.' },
    { name: 'Score and an AI alert', cue: 'AI alert', word: 'Medium risk', level: 2, note: 'An alert that looks as if it came from a computer.' },
  ],
  written: 'Every patient is made up. The research team prepared both the concern notes and the AI alerts; no AI runs during the study.',

  stepsTitle: 'What does a nurse do?',
  steps: (cases) => [
    'They use the code they are given, not their name. They answer five short questions and practise.',
    `They look at ${cases} made-up patients, one after the other, and see all three screens.`,
    'For each patient they choose a decision: “Call the doctor”, “Measure more often” or “Continue as planned”.',
    'They mark how worried they are about the patient and how sure they are of the decision.',
    'At the end there are short questions about how easy and how tiring the screens were.',
  ],

  trickTitle: 'The trick: half of the alerts are wrong on purpose',
  trick: [
    'If the alerts were always right, everybody who followed them would give the right answer. We could not tell whether the nurse was thinking or just following the screen.',
    'We do not tell the nurse at the start, because knowing it would change the decisions. We explain it at the end; they can then have their answers deleted.',
  ],

  keyTitle: 'Who decides what the right answer is?',
  key: 'Experienced nurses and doctors. Three experts look at each patient without knowing each other’s answer. The right answer is the decision they agree on.',

  readTitle: 'How is the result read?',
  readNote: 'The numbers below are made up, only to show how to read them. Each bar says how many of 100 decisions were right.',
  bars: [
    { name: 'No alert', value: 62 },
    { name: 'A colleague warned, and was right', value: 84 },
    { name: 'A colleague warned, and was wrong', value: 42 },
    { name: 'The AI warned, and was right', value: 83 },
    { name: 'The AI warned, and was wrong', value: 46 },
  ],
  percent: (n) => `${n}%`,
  read: 'If it really came out like this, we would say: a right alert helps the nurse (up from 62 to 84) and a wrong alert misleads them (down from 62 to 42).',

  aimTitle: 'What will it be good for?',
  aim: [
    'To show in numbers when an alert helps and when it does harm, before a hospital puts it on a screen.',
    'To compare a colleague’s concern and an AI alert under the same conditions.',
    'To share the results in a paper, also when they are not what we expected.',
  ],

  notTitle: 'What is it not?',
  not: (online) => [
    'It is not a medical device and is not used on real patients.',
    'It is not an exam that marks nurses. We measure the screens, not the people.',
    `It holds no real patient data and no nurse’s name. ${online ? 'Only the research team sees the answers.' : 'The answers stay on this computer.'}`,
  ],

  sourcesTitle: 'Where does each part come from?',
  sourcesNote: 'The source of everything used on the screens and in the questionnaires.',
  sources: [
    { what: 'NEWS2 score', cite: 'Royal College of Physicians. National Early Warning Score (NEWS) 2: Standardising the assessment of acute-illness severity in the NHS. London: RCP; 2017. The points are computed from this chart exactly.' },
    { what: 'Usability questionnaire (SUS, 10 items)', cite: 'Brooke J. SUS: a “quick and dirty” usability scale. In: Jordan PW et al. (eds), Usability Evaluation in Industry. London: Taylor & Francis; 1996. p. 189–194.' },
    { what: 'Turkish form of the SUS', cite: 'Demirkol D, Şeneler Ç. Uşak Üniversitesi Sosyal Bilimler Dergisi. 2018;11(3):237–253 (Table A2). Items and scale ends taken word for word, unchanged.' },
    { what: 'Workload questionnaire (NASA-TLX, 6 sliders, raw unweighted score)', cite: 'Hart SG, Staveland LE. Development of NASA-TLX (Task Load Index): results of empirical and theoretical research. Advances in Psychology. 1988;52:139–183. Raw score: Hart SG. NASA-Task Load Index (NASA-TLX); 20 years later. Proceedings of the Human Factors and Ergonomics Society Annual Meeting. 2006;50(9):904–908.' },
    { what: 'Turkish text of the NASA-TLX', cite: 'Provisional translation for now. The Turkish adaptation validated with nurses: Sönmez B, Oğuz Z, Kutlu L, Yıldırım A. Determination of nurses’ mental workloads using subjective methods. Journal of Clinical Nursing. 2017;26(3–4):514–523. doi:10.1111/jocn.13476. It replaces this text once its authors share the items.' },
    { what: '“What do you do now?” (3 choices)', cite: 'Written for this study. The idea behind it: in the NEWS2 guidance a higher score means measuring more often and telling a doctor (Royal College of Physicians, 2017). Experts decide the right answer.' },
    { what: '“How worried are you about this patient?” (0–10)', cite: 'Written for this study. A similar question is the Worry Factor, which asks for a nurse’s worry once, in 5 steps: Romero-Brufau S, Gaines K, Nicolas CT, Johnson MG, Hickman J, Huddleston JM. The fifth vital sign? Nurse worry predicts inpatient deterioration within 24 hours. JAMIA Open. 2019;2(4):465–470. doi:10.1093/jamiaopen/ooz033.' },
    { what: '“How sure are you?” (1–5)', cite: 'Written for this study. In a similar study nurses scored how sure they were of each judgement from 0 to 100: Yang H, Thompson C, Bland M. The effect of clinical experience, judgment task difficulty and time pressure on nurses’ confidence calibration in a high fidelity clinical simulation. BMC Medical Informatics and Decision Making. 2012;12:113. doi:10.1186/1472-6947-12-113.' },
    { what: 'Questions about the participant and comparing the screens', cite: 'The five background questions and the ranking of the screens were written for this study.' },
    { what: 'Validity of the questions written for this study', cite: 'Not shown yet. The similar examples are only what they lean on; their validity does not carry over. Experts give the questions their final form.' },
    { what: 'Cases', cite: 'Invented, not real patients. Experts set the right answer of each case (Experts tab).' },
    { what: 'Analysis (R)', cite: 'Mixed models: lme4 (Bates D, Mächler M, Bolker B, Walker S. Journal of Statistical Software. 2015;67(1):1–48), lmerTest (Kuznetsova A, Brockhoff PB, Christensen RHB. Journal of Statistical Software. 2017;82(13):1–26), glmmTMB (Brooks ME et al. The R Journal. 2017;9(2):378–400), ordinal for ordered answers (Christensen RHB), emmeans for comparisons (Lenth RV), DHARMa for model checks (Hartig F). Multiple-test correction: Holm S. A simple sequentially rejective multiple test procedure. Scandinavian Journal of Statistics. 1979;6(2):65–70.' },
  ],

  nextTitle: 'What happens next?',
  next: (target) => [
    { tab: 'experts', go: 'Experts', text: 'Experts decide the right answers. This must be finished before the nurses start.' },
    { tab: 'people', go: 'Participants', text: `Once the approvals are in place, the nurses take part. The target is ${target} people.` },
    { tab: 'report', go: 'Report', text: 'One button runs the analysis; the result comes with an explanation in words. The answers also download as a CSV file for RStudio.' },
  ],
  guide: 'The researcher guide, step by step',
};

export const aboutTexts: Record<Lang, typeof tr> = { tr, en };
