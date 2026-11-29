import type { ChangeEvent } from "react";

interface ViewerToolbarProps {
  label?: string;
  showDimensions: boolean;
  onShowDimensionsChange: (visible: boolean) => void;
}

export const ViewerToolbar = ({
  label = "Room and plan dimensions",
  showDimensions,
  onShowDimensionsChange,
}: ViewerToolbarProps) => (
  <div className="border-t border-slate-200 pt-3">
    <label className="flex cursor-pointer items-center gap-2 text-sm font-medium text-slate-700">
      <input
        type="checkbox"
        checked={showDimensions}
        onChange={(event: ChangeEvent<HTMLInputElement>) =>
          onShowDimensionsChange(event.target.checked)
        }
        className="h-4 w-4 accent-indigo-600"
      />
      {label}
    </label>
  </div>
);
