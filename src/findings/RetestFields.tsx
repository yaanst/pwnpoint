import { DATE } from '../report/mission';
import {
  type Finding,
  type Retest,
  RETEST_LABELS,
  RETEST_RESULTS,
  type RetestResult,
} from './model';

/** Outcome of the retest, once the client has worked on the fix. Hidden until one is set. */
export function RetestFields(props: {
  finding: Finding;
  onChange: (update: (prev: Finding) => Finding) => void;
}) {
  const retest = props.finding.retest;
  const patch = (p: Partial<Retest>) =>
    props.onChange((prev) => (prev.retest ? { ...prev, retest: { ...prev.retest, ...p } } : prev));
  return (
    <>
      <div class="field">
        <label for="f-retest">Retest</label>
        <select
          id="f-retest"
          value={retest?.result ?? ''}
          aria-describedby="f-retest-hint"
          onChange={(e) => {
            const result = e.currentTarget.value as RetestResult | '';
            props.onChange((prev) => {
              const { retest: old, ...rest } = prev;
              if (!result) return rest;
              return { ...rest, retest: { date: '', note: '', ...old, result } };
            });
          }}
        >
          <option value="">No retest yet</option>
          {RETEST_RESULTS.map((r) => (
            <option key={r} value={r}>
              {RETEST_LABELS[r]}
            </option>
          ))}
        </select>
        <p class="hint" id="f-retest-hint">
          Shown in the report next to the original severity, which stays as it was.
        </p>
      </div>
      {retest && (
        <>
          <div class="field">
            <label for="f-retest-date">Retest date</label>
            <input
              id="f-retest-date"
              type="date"
              value={retest.date}
              max="9999-12-31"
              onInput={(e) => {
                const date = e.currentTarget.value;
                if (!date || DATE.test(date)) patch({ date });
              }}
            />
          </div>
          <div class="field">
            <label for="f-retest-note">What was checked</label>
            <textarea
              id="f-retest-note"
              rows={2}
              value={retest.note}
              onInput={(e) => patch({ note: e.currentTarget.value })}
            />
          </div>
        </>
      )}
    </>
  );
}
