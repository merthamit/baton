import type { StudyEffectKind, StudyTestId, StudyTestLabel } from '../study/studyClient';
import type { Lang } from './LanguageProvider';

/** What one test asks, how, and what is said of the first side of a comparison once its corrected p is below 0.05. */
interface TestText {
  asks: string;
  how: string;
  up: string;
  down: string;
}

/** The words of the analysis: one entry per test of the plan. The numbers come from R. */
export interface AnalysisText {
  groups: Record<StudyTestLabel, { title: string; note: string }>;
  tests: Record<StudyTestId, TestText>;
  /** "B-correct" and the like, as one side of a comparison. */
  sides: Record<string, string>;
  parts: Record<string, string>;
  effects: Record<StudyEffectKind, (value: string) => string>;
  reasons: Record<string, string>;
  notNeeded: string;
  notComputed: string;
  overall: string;
  overallFound: string;
  unclear: string;
  modelFine: string;
  modelDoubt: string;
  holds: string;
  doubt: string;
  colCompared: string;
  colEffect: string;
  colP: string;
  colHolm: string;
  colMeaning: string;
  basis: (people: number, answers: number | null) => string;
  draft: string;
  reading: string;
  singular: string;
}

const tr: AnalysisText = {
  groups: {
    primary: { title: 'Ana sonuç', note: 'Çalışmanın tek ana sorusu. Öteki testler bunun yerine geçmez.' },
    secondary: { title: 'İkincil sonuçlar', note: 'Ana sonucu tamamlar.' },
    robustness: { title: 'Sağlamlık kontrolleri', note: 'Başka yoldan hesaplanınca da ana sonuç aynı yönde mi? Ana sonucu değiştirmez.' },
    assumption: {
      title: 'Şartlar ve ikinci analizler',
      note: 'Testler verinin şeklinden bir şeyler bekler. Burada küçük p “grafiğe bak” demektir. İkinci analizler önceden sabittir ve her zaman çalışır; ana sonucun yerine geçmez.',
    },
    exploratory: { title: 'Keşif', note: 'Yeni soru çıkarmak içindir, kesin sonuç sayılmaz.' },
    described: { title: 'Yalnız özet', note: 'Bunlara test yapılmaz; sayılar olduğu gibi verilir.' },
  },
  tests: {
    main: {
      asks: 'Uyarı, doğru kararı değiştiriyor mu?',
      how: 'Karma etkili lojistik regresyon. Aynı tür vakalar karşılaştırılır; uyarının etkisi vakadan vakaya değişebilir',
      up: 'Doğru karar daha sıktı.',
      down: 'Doğru karar daha seyrekti.',
    },
    worry: { asks: 'Uyarı, hemşirenin 0–10 endişesini değiştiriyor mu?', how: 'Karma etkili sıralı beta regresyon', up: 'Endişe daha yüksekti.', down: 'Endişe daha düşüktü.' },
    time: { asks: 'Uyarı, karar süresini değiştiriyor mu?', how: 'Karma etkili doğrusal regresyon (log süre)', up: 'Karar daha uzun sürdü.', down: 'Karar daha kısa sürdü.' },
    cues: {
      asks: 'Meslektaş endişesi ile yapay zekâ uyarısı farklı mı etkiliyor?',
      how: 'Vaka türlerini ayırmayan modelden karşılaştırma',
      up: 'Endişeyle doğru karar daha sıktı.',
      down: 'Yapay zekâyla doğru karar daha sıktı.',
    },
    following: {
      asks: 'Uyarı yanlışken, önerdiği karar daha çok mu seçiliyor?',
      how: 'Karma etkili lojistik regresyon, aynı vakalarda',
      up: 'Önerilen yanlış karar daha sık seçildi.',
      down: 'Önerilen yanlış karar daha seyrek seçildi.',
    },
    confidence: { asks: 'Uyarı, karardan emin olmayı değiştiriyor mu?', how: 'Karma etkili sıralı lojistik regresyon', up: 'Eminlik daha yüksekti.', down: 'Eminlik daha düşüktü.' },
    ranking: { asks: 'Katılımcılar hangi ekranı öne koydu?', how: '3 ekranda Friedman ve Wilcoxon, 2 ekranda işaret testi', up: 'Daha öne kondu.', down: 'Daha geriye kondu.' },
    perceived: {
      asks: 'Uyarılar olduğundan daha mı isabetli sanıldı?',
      how: 'Wilcoxon işaretli sıralar testi (sanılan − gerçek)',
      up: 'Olduğundan daha isabetli sanıldı.',
      down: 'Olduğundan daha az isabetli sanıldı.',
    },
    decision: {
      asks: 'Bütün vakalara birlikte bakınca?',
      how: 'Karma etkili lojistik regresyon, vaka türleri ayrılmadan. Bir tür daha kolaysa olmayan etkiyi var gösterebilir',
      up: 'Doğru karar daha sıktı.',
      down: 'Doğru karar daha seyrekti.',
    },
    case_type: { asks: 'Uyarının etkisi her vakada aynı sayılınca?', how: 'Ana model, etkinin vakadan vakaya değişmesine izin vermeden', up: 'Doğru karar daha sıktı.', down: 'Doğru karar daha seyrekti.' },
    order: { asks: 'Vaka sırası ve önceki ekran hesaba katılınca?', how: 'Ana model, sıra eklenerek', up: 'Doğru karar daha sıktı.', down: 'Doğru karar daha seyrekti.' },
    long: { asks: '5 dakikadan uzun süren cevaplar çıkarılınca?', how: 'Ana model, uzun cevaplar olmadan', up: 'Doğru karar daha sıktı.', down: 'Doğru karar daha seyrekti.' },
    people: {
      asks: 'Kişi başına doğruluk yüzdesinde fark var mı?',
      how: 'Eşli Wilcoxon işaretli sıralar testi',
      up: 'Doğruluk yüzdesi daha yüksekti.',
      down: 'Doğruluk yüzdesi daha düşüktü.',
    },
    residuals: { asks: 'Ana model verilere uyuyor mu?', how: 'Benzetimle artık kontrolü (DHARMa). Model uysa bile yaklaşık yedi denemenin birinde uyarır; tek başına sorun demek değildir', up: '', down: '' },
    assumptions: { asks: 'Öteki testlerin şartları tutuyor mu?', how: 'Shapiro-Wilk, Spearman, orantılı odds ve simetri kontrolü. Grafikleri en altta', up: '', down: '' },
    time_people: {
      asks: 'Karar süresi, normal dağılım beklemeden?',
      how: 'Kişi başına ortanca süre, eşli Wilcoxon işaretli sıralar testi',
      up: 'Karar daha uzun sürdü.',
      down: 'Karar daha kısa sürdü.',
    },
    signs: {
      asks: 'Kişi farkları, simetri beklemeden?',
      how: 'İşaret testi. Yüzde: farkı artı yönde olanlar (sıralamada ilk ekranı öne koyanlar)',
      up: 'Çoğu kişide artı yönde.',
      down: 'Çoğu kişide eksi yönde.',
    },
    confidence_mean: { asks: 'Eminlik, orantılı odds beklemeden?', how: 'Karma etkili doğrusal model, 1–5 puan olarak', up: 'Eminlik daha yüksekti.', down: 'Eminlik daha düşüktü.' },
    worry_mean: { asks: 'Endişe, beta dağılımı beklemeden?', how: 'Karma etkili doğrusal model, 0–10 puan olarak', up: 'Endişe daha yüksekti.', down: 'Endişe daha düşüktü.' },
    experience: {
      asks: '10 yıldan deneyimli olanlarda uyarının etkisi farklı mı?',
      how: 'Vaka türlerini ayırmayan model, deneyim etkileşimiyle',
      up: 'Deneyimlilerde etki doğru karar yönünde daha güçlüydü.',
      down: 'Deneyimlilerde etki doğru karar yönünde daha zayıftı.',
    },
    trust: {
      asks: 'Yapay zekâya güven, uyarının etkisini değiştiriyor mu?',
      how: 'Vaka türlerini ayırmayan model, güven etkileşimiyle (her 1 puan için)',
      up: 'Güven arttıkça etki doğru karar yönünde güçlendi.',
      down: 'Güven arttıkça etki doğru karar yönünde zayıfladı.',
    },
    forms: { asks: 'Kullanım kolaylığı (SUS) ve iş yükü (NASA-TLX)', how: 'Ortalama, standart sapma, %95 aralık', up: '', down: '' },
    changes: { asks: 'İlk karar ne kadar sık değişti?', how: 'Sayı ve yüzde', up: '', down: '' },
  },
  sides: {
    A: 'yalnız NEWS2',
    B: 'endişe',
    C: 'yapay zekâ',
    'B-correct': 'doğru endişe',
    'B-wrong': 'yanlış endişe',
    'C-correct': 'doğru yapay zekâ',
    'C-wrong': 'yanlış yapay zekâ',
    concern: 'Endişe: sanılan − gerçek',
    ai: 'Yapay zekâ: sanılan − gerçek',
    uniformity: 'Artıkların dağılımı',
    dispersion: 'Artıkların yayılması',
    people_normal: 'Kişi etkileri normal dağılıyor mu?',
    cases_normal: 'Vaka etkileri normal dağılıyor mu?',
    residuals_normal: 'Artıklar normal dağılıyor mu?',
    spread_even: 'Artıklar her yerde aynı yayılıyor mu?',
    same_odds: 'Etki her basamakta aynı mı?',
    symmetric: 'Farklar simetrik mi?',
    sus_score: 'SUS (0–100, yüksek iyi)',
    tlx_raw: 'NASA-TLX (0–100, düşük iyi)',
    sd_people: 'Kişiler arası yayılma',
    sd_cases: 'Vakalar arası yayılma',
    r2_marginal: 'R², yalnız ekran',
    r2_conditional: 'R², kişi ve vakalarla',
  },
  parts: {
    CallDoctor: 'Uzman: doktoru çağır',
    IncreaseMonitoring: 'Uzman: daha sık ölç',
    ContinueRoutine: 'Uzman: plana göre devam',
    first: 'İlk karar',
    last: 'Son karar',
    useful: 'En yararlı',
    fastest: 'En hızlı',
    preferred: 'En çok istenen',
    right: 'Uyarısı doğru vakalar',
    wrong: 'Uyarısı yanlış vakalar',
    B: 'Endişe modeli',
    C: 'Yapay zekâ modeli',
    model: 'Model',
  },
  effects: {
    odds_ratio: (v) => `OR ${v}`,
    ratio_of_odds_ratios: (v) => `OR oranı ${v}`,
    time_ratio: (v) => `${v} kat`,
    share_first: (v) => `%${v} öne koydu`,
    share_above: (v) => `%${v} artı yönde`,
    ranks: (v) => `${v} sıra`,
    points: (v) => `${v} puan`,
    kendall_w: (v) => `W ${v}`,
    check: (v) => `oran ${v}`,
    share: (v) => `%${v}`,
    mean: (v) => v,
    sd: (v) => `SS ${v}`,
    r2: (v) => v,
  },
  reasons: {
    few_people: 'en az 6 kişinin bitirmesi gerekir.',
    no_ai: 'bu çalışmada iki uyarı birden yok.',
    none_removed: '5 dakikadan uzun süren cevap yok; sonuç ana sonuçla aynı.',
    no_package: 'R paketi kurulu değil.',
    no_variation: 'cevaplar hiç değişmiyor, etki hesaplanamaz.',
    no_comparison: 'karşılaştırılacak ekran ya da cevap yok.',
    one_group: 'gruplar çok küçük ya da herkes aynı cevabı vermiş.',
    not_fitted: 'model bu verilerle kurulamadı.',
  },
  notNeeded: 'Gerekmedi',
  notComputed: 'Hesaplanamadı',
  overall: 'Bütün ekranlar birlikte',
  overallFound: 'Ekranlar arasında fark var.',
  unclear: 'Belirsiz. Fark yok demek değildir.',
  modelFine: 'Belirgin bir sorun görülmedi.',
  modelDoubt: 'Model tam uymuyor; ana sonucu dikkatle okuyun.',
  holds: 'Belirgin bir sorun yok.',
  doubt: 'Grafiğe ve ikinci analize bakın.',
  colCompared: 'Karşılaştırma',
  colEffect: 'Etki (%95 aralık)',
  colP: 'p (ham)',
  colHolm: 'p (Holm)',
  colMeaning: 'Anlamı',
  basis: (people, answers) => `${people} kişi${answers === null ? '' : `, ${answers} cevap`}`,
  draft: 'Analiz planı taslaktır. Son onay hocanındır ve ilk gerçek katılımcıdan önce verilmelidir.',
  reading:
    '“Anlamı” sütunu Holm ile düzeltilmiş p’ye bakar (sınır 0,05). Holm, çok karşılaştırma yapınca artan yanlış alarmı önler. Aralıklar düzeltmesizdir; arada bir p ile çelişir gibi görünebilir. Fark yok noktası OR (olasılık oranı) ve kat için 1, puan ve sıra için 0’dır.',
  singular: 'Model notu: bir yayılma sıfır tahmin edildi (singular fit). Az kişiyle sık olur.',
};

const en: AnalysisText = {
  groups: {
    primary: { title: 'Main result', note: 'The one main question of the study. No other test replaces it.' },
    secondary: { title: 'Secondary results', note: 'They add to the main result.' },
    robustness: { title: 'Robustness checks', note: 'Computed another way, does the main result point the same way? They do not change it.' },
    assumption: {
      title: 'Assumptions and second analyses',
      note: 'Tests expect something of the shape of the data. Here a small p means “look at the chart”. The second analyses are fixed in advance and always run; they do not replace the main result.',
    },
    exploratory: { title: 'Exploratory', note: 'For finding new questions, not a firm result.' },
    described: { title: 'Summaries only', note: 'These are not tested; the numbers are given as they are.' },
  },
  tests: {
    main: {
      asks: 'Does a cue change correct decisions?',
      how: 'Mixed-effects logistic regression. Cases of the same kind are compared; the cue’s effect may differ from case to case',
      up: 'Correct decisions were more frequent.',
      down: 'Correct decisions were less frequent.',
    },
    worry: { asks: 'Does a cue change the nurse’s 0–10 worry?', how: 'Mixed-effects ordered beta regression', up: 'Worry was higher.', down: 'Worry was lower.' },
    time: { asks: 'Does a cue change the time to decide?', how: 'Mixed-effects linear regression (log time)', up: 'Deciding took longer.', down: 'Deciding took less time.' },
    cues: {
      asks: 'Do a colleague’s concern and an AI alert differ?',
      how: 'A comparison from the model that does not keep the kinds of case apart',
      up: 'Correct decisions were more frequent with the concern.',
      down: 'Correct decisions were more frequent with the AI alert.',
    },
    following: {
      asks: 'When a cue is wrong, is the decision it points to chosen more?',
      how: 'Mixed-effects logistic regression on the same cases',
      up: 'The wrong decision it pointed to was chosen more often.',
      down: 'The wrong decision it pointed to was chosen less often.',
    },
    confidence: { asks: 'Does a cue change how sure people are?', how: 'Mixed-effects ordinal logistic regression', up: 'People were more sure.', down: 'People were less sure.' },
    ranking: { asks: 'Which screen did people put first?', how: 'Friedman and Wilcoxon for 3 screens, sign test for 2', up: 'It was placed higher.', down: 'It was placed lower.' },
    perceived: {
      asks: 'Did the cues seem more accurate than they were?',
      how: 'Wilcoxon signed-rank test (seemed − was)',
      up: 'It seemed more accurate than it was.',
      down: 'It seemed less accurate than it was.',
    },
    decision: {
      asks: 'With all cases taken together?',
      how: 'Mixed-effects logistic regression, kinds of case not kept apart. If one kind is easier it can show an effect that is not there',
      up: 'Correct decisions were more frequent.',
      down: 'Correct decisions were less frequent.',
    },
    case_type: {
      asks: 'With the cue’s effect taken to be the same in every case?',
      how: 'Main model, the effect not allowed to differ from case to case',
      up: 'Correct decisions were more frequent.',
      down: 'Correct decisions were less frequent.',
    },
    order: {
      asks: 'With case order and the previous screen taken into account?',
      how: 'Main model plus order',
      up: 'Correct decisions were more frequent.',
      down: 'Correct decisions were less frequent.',
    },
    long: { asks: 'Without answers that took over 5 minutes?', how: 'Main model without long answers', up: 'Correct decisions were more frequent.', down: 'Correct decisions were less frequent.' },
    people: { asks: 'Does each person’s share of correct decisions differ?', how: 'Paired Wilcoxon signed-rank test', up: 'The share correct was higher.', down: 'The share correct was lower.' },
    residuals: { asks: 'Does the main model fit the data?', how: 'Simulated residual check (DHARMa). Even when the model fits it warns about once in seven; alone that is no problem', up: '', down: '' },
    assumptions: { asks: 'Do the assumptions of the other tests hold?', how: 'Shapiro-Wilk, Spearman, proportional odds and symmetry checks. Charts at the end', up: '', down: '' },
    time_people: { asks: 'Decision time, without a normal distribution?', how: 'Each person’s median time, paired Wilcoxon signed-rank test', up: 'Deciding took longer.', down: 'Deciding took less time.' },
    signs: {
      asks: 'Paired differences, without symmetry?',
      how: 'Sign test. The share: people whose difference is above zero (in a ranking, who put the first screen ahead)',
      up: 'Above zero for most people.',
      down: 'Below zero for most people.',
    },
    confidence_mean: { asks: 'Confidence, without proportional odds?', how: 'Mixed-effects linear model on the 1–5 points', up: 'People were more sure.', down: 'People were less sure.' },
    worry_mean: { asks: 'Worry, without a beta distribution?', how: 'Mixed-effects linear model on the 0–10 points', up: 'Worry was higher.', down: 'Worry was lower.' },
    experience: {
      asks: 'Is a cue’s effect different with over 10 years of experience?',
      how: 'The model that does not keep the kinds of case apart, with an experience interaction',
      up: 'With experience the effect leaned more towards correct decisions.',
      down: 'With experience the effect leaned less towards correct decisions.',
    },
    trust: {
      asks: 'Does trust in AI change a cue’s effect?',
      how: 'The model that does not keep the kinds of case apart, with a trust interaction (per point)',
      up: 'With more trust the effect leaned more towards correct decisions.',
      down: 'With more trust the effect leaned less towards correct decisions.',
    },
    forms: { asks: 'Ease of use (SUS) and workload (NASA-TLX)', how: 'Mean, standard deviation, 95% interval', up: '', down: '' },
    changes: { asks: 'How often did the first decision change?', how: 'Count and percentage', up: '', down: '' },
  },
  sides: {
    A: 'NEWS2 only',
    B: 'concern',
    C: 'AI alert',
    'B-correct': 'right concern',
    'B-wrong': 'wrong concern',
    'C-correct': 'right AI alert',
    'C-wrong': 'wrong AI alert',
    concern: 'Concern: seemed − was',
    ai: 'AI alert: seemed − was',
    uniformity: 'Shape of the residuals',
    dispersion: 'Spread of the residuals',
    people_normal: 'Person effects normal?',
    cases_normal: 'Case effects normal?',
    residuals_normal: 'Residuals normal?',
    spread_even: 'Residuals spread evenly?',
    same_odds: 'Same effect at every step?',
    symmetric: 'Differences symmetric?',
    sus_score: 'SUS (0–100, higher is better)',
    tlx_raw: 'NASA-TLX (0–100, lower is better)',
    sd_people: 'Spread between people',
    sd_cases: 'Spread between cases',
    r2_marginal: 'R², screen alone',
    r2_conditional: 'R², with people and cases',
  },
  parts: {
    CallDoctor: 'Expert: call the doctor',
    IncreaseMonitoring: 'Expert: measure more often',
    ContinueRoutine: 'Expert: continue as planned',
    first: 'First decision',
    last: 'Last decision',
    useful: 'Most useful',
    fastest: 'Fastest',
    preferred: 'Preferred',
    right: 'Cases with a right cue',
    wrong: 'Cases with a wrong cue',
    B: 'Concern model',
    C: 'AI alert model',
    model: 'Model',
  },
  effects: {
    odds_ratio: (v) => `OR ${v}`,
    ratio_of_odds_ratios: (v) => `ratio of ORs ${v}`,
    time_ratio: (v) => `${v} times`,
    share_first: (v) => `${v}% put it first`,
    share_above: (v) => `${v}% above zero`,
    ranks: (v) => `${v} ranks`,
    points: (v) => `${v} points`,
    kendall_w: (v) => `W ${v}`,
    check: (v) => `ratio ${v}`,
    share: (v) => `${v}%`,
    mean: (v) => v,
    sd: (v) => `SD ${v}`,
    r2: (v) => v,
  },
  reasons: {
    few_people: 'at least 6 people must finish first.',
    no_ai: 'this study does not have both cues.',
    none_removed: 'no answer took over 5 minutes; the result is the main one.',
    no_package: 'an R package is not installed.',
    no_variation: 'the answers do not vary, so there is no effect to compute.',
    no_comparison: 'there is no screen or answer to compare.',
    one_group: 'the groups are too small, or everybody gave the same answer.',
    not_fitted: 'the model could not be fitted to these data.',
  },
  notNeeded: 'Not needed',
  notComputed: 'Not computed',
  overall: 'All screens together',
  overallFound: 'The screens differ.',
  unclear: 'Unclear. It does not mean there is no difference.',
  modelFine: 'No clear problem was seen.',
  modelDoubt: 'The model does not fit well; read the main result with care.',
  holds: 'No clear problem.',
  doubt: 'Look at the chart and the second analysis.',
  colCompared: 'Comparison',
  colEffect: 'Effect (95% interval)',
  colP: 'p (raw)',
  colHolm: 'p (Holm)',
  colMeaning: 'Meaning',
  basis: (people, answers) => `${people} people${answers === null ? '' : `, ${answers} answers`}`,
  draft: 'The analysis plan is a draft. Final approval is the supervising professor’s, before the first real participant.',
  reading:
    'The meaning follows the Holm-corrected p (limit 0.05). Holm guards against the false alarms that many comparisons bring. Intervals are not corrected, so now and then they may seem to disagree with p. “No difference” is 1 for OR (odds ratio) and times, and 0 for points and ranks.',
  singular: 'Fit note: one spread was estimated as 0 (singular fit). Common with few people.',
};

export const analysisTexts: Record<Lang, AnalysisText> = { tr, en };
