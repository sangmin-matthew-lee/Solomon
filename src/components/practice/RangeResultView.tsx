import { useMemo, useState } from "react";
import { useI18n } from "../../i18n";
import { COMFY_RMS_CV, type Mark } from "../../sing/comfort";
import { noteName, octaveOf } from "../../sing/notes";
import { octaveColor, octaveLayers, octavesIn } from "../../sing/octaveStack";
import type { RangeResult } from "../../sing/rangeStore";
import { MiniKeyboard } from "./MiniKeyboard";
import { OctaveKeyboard, OctaveLegend } from "./OctaveKeyboard";
import { RangeStaff } from "./RangeStaff";

interface Props {
  result: RangeResult;
  onMark: (midi: number, mark: Mark) => void;
  onAgain: () => void;
  onDelete: () => void;
  onFalsetto: () => void;
}

export function RangeResultView({
  result,
  onMark,
  onAgain,
  onDelete,
  onFalsetto,
}: Props) {
  const { t } = useI18n();
  const [full, setFull] = useState(false);
  const chest = useMemo(() => {
    const byMidi = new Map<number, RangeResult["steps"][number]>();
    for (const s of result.steps)
      if (s.voice === "chest" && (s.outcome === "pass" || !byMidi.has(s.midi)))
        byMidi.set(s.midi, s);
    return [...byMidi.values()].sort((a, b) => a.midi - b.midi);
  }, [result.steps]);
  const passed = useMemo(
    () => new Set(chest.filter((s) => s.outcome === "pass").map((s) => s.midi)),
    [chest],
  );
  const layers = useMemo(() => octaveLayers(passed), [passed]);
  const { low, high, comfortable } = result;
  const date = new Date(result.measuredAt).toLocaleString();

  if (low === null || high === null)
    return (
      <section className="range-result">
        <p className="range-headline">{t("practice.range.none")}</p>
        <div className="range-go">
          <button className="primary" onClick={onAgain}>
            {t("practice.range.again")}
          </button>
          <button onClick={onDelete}>{t("practice.range.delete")}</button>
        </div>
      </section>
    );

  return (
    <section className="range-result">
      <p className="range-headline">
        {t("practice.range.result", {
          low: noteName(low),
          high: noteName(high),
        })}
      </p>
      <p className="muted">
        {t("practice.range.span", {
          n: result.semitones,
          oct: (result.semitones / 12).toFixed(1),
        })}
      </p>
      {result.gaps.length > 0 && (
        <p className="muted small">
          {t("practice.range.gaps", {
            notes: result.gaps.map(noteName).join(", "),
          })}
        </p>
      )}
      {result.falsettoHigh !== null && (
        <p>
          {t("practice.range.falsettoResult", {
            note: noteName(result.falsettoHigh),
          })}
        </p>
      )}
      <p className="range-comfy">
        {comfortable
          ? t("practice.range.comfy", {
              low: noteName(comfortable.low),
              high: noteName(comfortable.high),
            })
          : t("practice.range.comfyNone")}
        <br />
        <span className="muted small">{t("practice.range.estimate")}</span>
      </p>

      <div className="range-keys">
        <label className="inline">
          <input
            type="checkbox"
            checked={full}
            onChange={(e) => setFull(e.target.checked)}
          />{" "}
          {t("practice.range.fullKeyboard")}
        </label>
        {full ? (
          <MiniKeyboard
            low={Math.min(low, comfortable?.low ?? low) - 2}
            high={high + 2}
            target={null}
            achieved={passed}
            colorOf={(m) => octaveColor(octaveOf(m))}
            comfortable={comfortable}
          />
        ) : (
          <OctaveKeyboard layers={layers} />
        )}
        <OctaveLegend octaves={octavesIn(layers)} />
        {full && comfortable && (
          <p className="muted small">{t("practice.range.comfyOutline")}</p>
        )}
      </div>

      <RangeStaff low={low} high={high} comfortable={comfortable} />

      <h3>{t("practice.range.feelTitle")}</h3>
      <p className="muted small">{t("practice.range.feelHelp")}</p>
      <div className="range-table-wrap">
        <table className="range-table">
          <thead>
            <tr>
              <th>{t("practice.range.col.note")}</th>
              <th>{t("practice.range.col.steady")}</th>
              <th>{t("practice.range.col.lock")}</th>
              <th>{t("practice.range.col.loud")}</th>
              <th>{t("practice.range.col.feel")}</th>
            </tr>
          </thead>
          <tbody>
            {chest.map((s) => {
              const m = s.metrics;
              const mark = result.marks[s.midi];
              return (
                <tr
                  key={s.midi}
                  className={
                    s.outcome !== "pass"
                      ? "missed"
                      : comfortable &&
                          s.midi >= comfortable.low &&
                          s.midi <= comfortable.high
                        ? "in-comfy"
                        : ""
                  }
                >
                  <td>{noteName(s.midi)}</td>
                  {m ? (
                    <>
                      <td>±{Math.round(m.stdCents)}</td>
                      <td>{(m.lockMs / 1000).toFixed(1)}s</td>
                      <td>
                        {m.rmsCv <= COMFY_RMS_CV
                          ? t("practice.range.loudEven")
                          : t("practice.range.loudUneven")}
                      </td>
                      <td>
                        <span
                          className="inline-group"
                          role="group"
                          aria-label={noteName(s.midi)}
                        >
                          {(["easy", "hard"] as const).map((k) => (
                            <button
                              key={k}
                              className={mark === k ? "selected" : ""}
                              aria-pressed={mark === k}
                              onClick={() => onMark(s.midi, k)}
                            >
                              {t(`practice.range.mark.${k}`)}
                            </button>
                          ))}
                        </span>
                      </td>
                    </>
                  ) : (
                    <td colSpan={4} className="muted">
                      {t(
                        s.outcome === "skip"
                          ? "practice.range.skipped"
                          : "practice.range.missed",
                      )}
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <p className="muted small">{t("practice.range.measuredAt", { date })}</p>
      <div className="range-go">
        <button className="primary" onClick={onAgain}>
          {t("practice.range.again")}
        </button>
        <button onClick={onFalsetto}>{t("practice.range.falsetto")}</button>
        <button onClick={onDelete}>{t("practice.range.delete")}</button>
      </div>
    </section>
  );
}
