import type { BuildableSpaceResult } from "../../../types";
import { formatProjectArea, formatProjectLength } from "../../../measurement";

export const BuildableSpaceSummary = ({ result }: { result: BuildableSpaceResult }) => {
  const areas = [
    { name: "Original land", area: result.originalLandArea, color: "bg-slate-400" },
    { name: "Buildable land", area: result.buildableLand.area, color: "bg-emerald-600" },
    { name: "Usable rectangle", area: result.usableLand.area, color: "bg-blue-600" },
  ];
  const length = (value: number) => formatProjectLength(value, "meter", { maximumFractionDigits: 2 });
  return (
    <section className="space-y-4" aria-label="Buildable-space analysis">
      <div>
        <h2 className="text-sm font-semibold text-slate-900">Buildable-space review</h2>
        <dl className="mt-3 space-y-3">
          {areas.map(({ name, area, color }) => {
            const percent = result.originalLandArea > 0 ? area / result.originalLandArea * 100 : 0;
            return (
              <div key={name}>
                <div className="flex items-baseline justify-between gap-2 text-xs">
                  <dt className="text-slate-600">{name}</dt>
                  <dd className="font-semibold tabular-nums text-slate-900">{formatProjectArea(area, "square-meter")}</dd>
                </div>
                <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-slate-100" aria-hidden="true">
                  <div className={`h-full rounded-full ${color}`} style={{ width: `${Math.max(0, Math.min(100, percent))}%` }} />
                </div>
              </div>
            );
          })}
        </dl>
        <p className="mt-2 text-xs text-slate-500">{result.originalLandArea > 0 ? (result.usableLand.area / result.originalLandArea * 100).toFixed(0) : 0}% of original land is inside the usable rectangle.</p>
      </div>
      <dl className="grid grid-cols-2 gap-3 border-y border-slate-200 py-3 text-sm">
        <div><dt className="text-xs text-slate-500">Maximum width</dt><dd className="mt-1 font-semibold tabular-nums">{length(result.usableLand.width)}</dd></div>
        <div><dt className="text-xs text-slate-500">Maximum length</dt><dd className="mt-1 font-semibold tabular-nums">{length(result.usableLand.length)}</dd></div>
      </dl>
      <details open className="text-xs">
        <summary className="cursor-pointer font-semibold text-slate-800">Edge setbacks</summary>
        <div className="mt-2 overflow-x-auto">
          <table className="w-full border-collapse text-left tabular-nums">
            <thead className="border-b border-slate-200 text-slate-500">
              <tr><th className="py-2 font-medium">Edge</th><th className="py-2 text-right font-medium">Base</th><th className="py-2 text-right font-medium">Road adj.</th><th className="py-2 text-right font-medium">Total</th></tr>
            </thead>
            <tbody>
              {[...result.buildableLand.edgeSetbacks].sort((a, b) => a.edgeIndex - b.edgeIndex).map((edge) => (
                <tr key={edge.edgeIndex} className="border-b border-slate-100">
                  <td className="py-2"><span className="font-medium">E{edge.edgeIndex + 1}</span> <span className="capitalize text-slate-500">{edge.side}</span>{edge.roadType && <span className="block text-slate-500">Entry road</span>}</td>
                  <td className="py-2 text-right">{length(edge.baseSetback)}</td>
                  <td className="py-2 text-right">{edge.roadAdjustment > 0 ? "+" : ""}{length(edge.roadAdjustment)}</td>
                  <td className="py-2 text-right font-semibold">{length(edge.finalSetback)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
      <p className="text-xs leading-relaxed text-slate-500">Profile: {result.referenceProfile}. Research setbacks are not verified local regulations.</p>
    </section>
  );
};
