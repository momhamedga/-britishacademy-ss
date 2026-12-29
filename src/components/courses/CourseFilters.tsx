"use client";
import { Check } from "lucide-react";
import { useAcademyStore } from "@/store/useAcademyStore";
import { CATEGORIES } from "@/lib/constants";
import Select from "@/components/admin/ui/Select";

function CustomCheckbox({
  checked,
  label,
  onChange,
}: {
  checked: boolean;
  label: string;
  onChange: () => void;
}) {
  return (
    <label className="flex items-center gap-3 px-3 py-2 rounded-ba-sm hover:bg-ba-surface-2 cursor-pointer group transition-colors focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-ba-focus">
      <input
        type="checkbox"
        checked={checked}
        onChange={onChange}
        className="sr-only"
      />
      <span
        aria-hidden="true"
        className={[
          "h-4 w-4 shrink-0 rounded-[4px] border flex items-center justify-center transition-colors",
          checked
            ? "bg-ba-navy-800 border-ba-navy-800 text-white"
            : "bg-white border-ba-border-strong group-hover:border-ba-navy-800",
        ].join(" ")}
      >
        {checked && <Check className="h-3 w-3" strokeWidth={2.5} />}
      </span>
      <span className={`text-xs font-semibold transition-colors ${checked ? "text-ba-navy-900" : "text-ba-text-muted"}`}>
        {label}
      </span>
    </label>
  );
}

export default function CourseFilters() {
  const activeCategory = useAcademyStore((state) => state.activeCategory);
  const activeLevel = useAcademyStore((state) => state.activeLevel);
  const activeDuration = useAcademyStore((state) => state.activeDuration);

  const setActiveCategory = useAcademyStore((state) => state.setActiveCategory);
  const setActiveLevel = useAcademyStore((state) => state.setActiveLevel);
  const setActiveDuration = useAcademyStore((state) => state.setActiveDuration);
  const resetFilters = useAcademyStore((state) => state.resetFilters);

  const LEVELS = [
    { id: "Beginner", label: "Beginner" },
    { id: "Intermediate", label: "Intermediate" },
    { id: "Advanced", label: "Advanced" },
  ];

  const handleCategoryChange = (id: string) => {
    setActiveCategory(activeCategory === id ? "all" : id);
  };

  const handleLevelChange = (id: string) => {
    setActiveLevel(activeLevel === id ? "" : id);
  };

  return (
    <div className="flex flex-col gap-8">
      {/* Specialization */}
      <div className="space-y-4">
        <h3 className="text-xs font-black uppercase tracking-widest text-navy/40 px-2">Specialization</h3>
        <div className="flex flex-col gap-1">
          {CATEGORIES.map((cat) => (
            <CustomCheckbox
              key={cat.id}
              checked={activeCategory === cat.id}
              label={cat.label}
              onChange={() => handleCategoryChange(cat.id)}
            />
          ))}
        </div>
      </div>

      {/* Level */}
      <div className="space-y-4">
        <h3 className="text-xs font-black uppercase tracking-widest text-navy/40 px-2">Level</h3>
        <div className="flex flex-col gap-1">
          {LEVELS.map((level) => (
            <CustomCheckbox
              key={level.id}
              checked={activeLevel === level.id}
              label={level.label}
              onChange={() => handleLevelChange(level.id)}
            />
          ))}
        </div>
      </div>

      {/* Duration */}
      <div className="space-y-4 px-2">
        <h3 className="text-xs font-black uppercase tracking-widest text-navy/40">Duration</h3>
        <Select
          id="course-filter-duration"
          value={activeDuration || ""}
          onChange={(e) => setActiveDuration(e.target.value)}
        >
          <option value="">All Durations</option>
          <option value="Days">Short (1-3 Days)</option>
          <option value="Week">Medium (1 Week+)</option>
        </Select>
      </div>

      <div className="pt-4 space-y-3">
        {(activeCategory !== "all" || activeLevel || activeDuration) && (
          <button
            type="button"
            onClick={resetFilters}
            className="w-full bg-red-50 text-red-500 font-black uppercase py-4 rounded-xl text-[10px] tracking-[0.2em] shadow-sm hover:bg-red-100 transition-all active:scale-[0.98]"
          >
            Clear All Filters
          </button>
        )}
      </div>
    </div>
  );
}
