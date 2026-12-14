import type { News2Parameter, ScorePoint } from '../api/types';
import { subScoreKey } from '../api/types';
import { useT } from '../i18n/LanguageProvider';
import { parameterLabel, readingOf } from '../risk';
import { clock } from '../time';

const parameters: News2Parameter[] = ['RespirationRate', 'SpO2', 'SupplementalOxygen', 'SystolicBp', 'PulseRate', 'Temperature', 'Consciousness'];

/**
 * The measurements as on a bedside chart: one row for each, time from left to right, so the table fits a phone with
 * nothing hidden beside it. A reading's points stand next to it ("22 +3") and it is shaded too.
 */
export function MeasureTable({ points }: { points: ScorePoint[] }) {
  const { t, lang } = useT();
  const read = (parameter: News2Parameter, { input }: ScorePoint) => {
    if (parameter === 'SupplementalOxygen' && input.onSupplementalOxygen !== null) {
      return input.onSupplementalOxygen ? t.studyOnOxygen : t.studyOnAir;
    }
    const reading = readingOf(parameter, input, t) ?? '—';
    return lang === 'tr' ? reading.replace('.', ',').replace(/(\d+)%/, '%$1') : reading;
  };
  return (
    <table className="measures">
      <caption className="visually-hidden">{t.observations}</caption>
      <thead>
        <tr>
          <th scope="col">{t.colTime}</th>
          {points.map((p) => (
            <th key={p.at} scope="col">
              {clock(p.at)}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {parameters.map((parameter) => (
          <tr key={parameter}>
            <th scope="row">{parameterLabel(parameter, t)}</th>
            {points.map((p) => {
              const sub = p.subScores[subScoreKey(parameter)];
              return (
                <td key={p.at} data-sub={sub ?? 'none'}>
                  {read(parameter, p)}
                  {sub !== null && sub > 0 && <sup className="sub">+{sub}</sup>}
                </td>
              );
            })}
          </tr>
        ))}
      </tbody>
      <tfoot>
        <tr>
          <th scope="row">{t.colTotal}</th>
          {points.map((p) => (
            <td key={p.at}>{p.total ?? '—'}</td>
          ))}
        </tr>
      </tfoot>
    </table>
  );
}
