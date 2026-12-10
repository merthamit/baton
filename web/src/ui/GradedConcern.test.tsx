import { describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderIn } from '../test/render';
import { bed, chain } from '../fixtures';
import { BedCard } from '../board/BedCard';
import { ChainPanel } from '../patient/ChainPanel';
import { ConfirmDialog } from './ConfirmDialog';
import { markersOf } from '../patient/PatientDetail';

// WP1: a concern has a grade (0 not worried now, 1 mild, 2 clear, 3 serious), entered with one tap and shown beside NEWS2.

describe('graded concern on the card', () => {
  it('shows the grade in words next to the time', () => {
    renderIn(<BedCard bed={bed({ escalation: chain({ concernLevel: 3 }) })} selected={false} onSelect={() => {}} />);

    expect(screen.getByText('Concern 20:15 · serious')).toBeInTheDocument();
  });

  it('shows it in Turkish', () => {
    renderIn(<BedCard bed={bed({ escalation: chain({ concernLevel: 1 }) })} selected={false} onSelect={() => {}} />, 'tr');

    expect(screen.getByText('Endişe 20:15 · hafif')).toBeInTheDocument();
  });

  it('without a grade (an older record) shows the plain concern', () => {
    renderIn(<BedCard bed={bed({ escalation: chain({ concernLevel: undefined }) })} selected={false} onSelect={() => {}} />);

    expect(screen.getByText('Concern 20:15')).toBeInTheDocument();
  });
});

describe('graded concern in the chain', () => {
  it('names the grade of each concern record', () => {
    renderIn(
      <ChainPanel
        state={chain({ concernLevel: 0, concernRaisedAt: null, concernNote: null })}
        records={[
          { at: '2026-11-23T20:15:00+03:00', kind: 'ConcernRaised', by: 'Practitioner/synthetic-nurse', tier: null, text: 'Restless', simulated: null, level: 2 },
          { at: '2026-11-23T22:00:00+03:00', kind: 'ConcernRaised', by: 'Practitioner/synthetic-nurse', tier: null, text: 'Settled', simulated: null, level: 0 },
        ]}
      />,
    );

    expect(screen.getByText('Concern flag · clear')).toBeInTheDocument();
    expect(screen.getByText('No longer worried')).toBeInTheDocument();
  });
});

describe('concern dialog', () => {
  it('needs a grade, one tap, before it can be confirmed', async () => {
    const onConfirm = vi.fn();
    renderIn(<ConfirmDialog title="Raise concern · Bed 02" withNote withLevel onConfirm={onConfirm} onCancel={() => {}} />);
    const confirm = screen.getByRole('button', { name: 'Confirm' });

    expect(confirm).toBeDisabled();
    expect(screen.queryByRole('radio', { name: /Not worried now/ })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('radio', { name: /Serious/ }));
    await userEvent.click(confirm);

    expect(onConfirm).toHaveBeenCalledWith({ text: '', tier: undefined, level: 3 });
  });

  it('offers "not worried now" while a concern is open', async () => {
    const onConfirm = vi.fn();
    renderIn(<ConfirmDialog title="Raise concern · Bed 02" withNote withLevel canClear onConfirm={onConfirm} onCancel={() => {}} />);

    await userEvent.click(screen.getByRole('radio', { name: /Not worried now/ }));
    await userEvent.type(screen.getByLabelText(/Note/), 'Settled');
    await userEvent.click(screen.getByRole('button', { name: 'Confirm' }));

    expect(onConfirm).toHaveBeenCalledWith({ text: 'Settled', tier: undefined, level: 0 });
  });
});

describe('graded concern on the chart', () => {
  it('flags an open concern but not a "not worried now"', () => {
    const markers = markersOf(
      [
        { at: '2026-11-23T20:15:00+03:00', kind: 'ConcernRaised', by: 'Practitioner/synthetic-nurse', tier: null, text: 'Restless', simulated: null, level: 2 },
        { at: '2026-11-23T22:00:00+03:00', kind: 'ConcernRaised', by: 'Practitioner/synthetic-nurse', tier: null, text: 'Settled', simulated: null, level: 0 },
      ],
      [],
    );

    expect(markers.map((m) => m.at)).toEqual(['2026-11-23T20:15:00+03:00']);
  });
});
