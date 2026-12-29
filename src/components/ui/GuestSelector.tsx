import { useId, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { Minus, Plus } from "lucide-react";
import { cn } from "../../lib/cn";

export interface GuestCount {
  adults: number;
  children: number;
  infants: number;
  pets: number;
}

interface GuestSelectorProps {
  maxGuests: number;
  villaName: string;
  value?: GuestCount;
  onChange?: (guests: GuestCount) => void;
  errors?: Partial<Record<keyof GuestCount, string>>;
  isKrib1?: boolean;
  additionalGuestFee?: number;
  compact?: boolean;
  idPrefix?: string;
}

const defaultGuests: GuestCount = { adults: 2, children: 0, infants: 0, pets: 0 };

const PEOPLE = [
  { key: "adults" as const, label: "Adults", description: "Age 13+", min: 1 },
  { key: "children" as const, label: "Children", description: "Age 2–12", min: 0 },
  { key: "infants" as const, label: "Infants", description: "Under 2", min: 0 },
];

const formatPrice = (amount: number) =>
  `₱${amount.toLocaleString("en-PH")}`;

export function GuestSelector({
  maxGuests,
  villaName,
  value = defaultGuests,
  onChange,
  errors = {},
  isKrib1 = false,
  additionalGuestFee = 0,
  compact = false,
  idPrefix = "guest-selector",
}: GuestSelectorProps) {
  const [isExpanded, setIsExpanded] = useState(false);
  const reduceMotion = useReducedMotion();
  const generatedId = useId().replace(/:/g, "");
  const prefix = `${idPrefix}-${generatedId}`;
  const chargeableGuests = value.adults + value.children;
  const additionalGuests = Math.max(0, chargeableGuests - maxGuests);
  const isOverCapacity = additionalGuests > 0;
  const progressValue = maxGuests > 0
    ? Math.min(chargeableGuests, maxGuests)
    : 0;
  const progressPercent = maxGuests > 0
    ? (progressValue / maxGuests) * 100
    : 0;

  function updateCount(key: keyof GuestCount, delta: number) {
    const minimum = key === "adults" ? 1 : 0;
    const maximum = key === "pets" ? 2 : Number.POSITIVE_INFINITY;
    const nextCount = Math.min(maximum, Math.max(minimum, value[key] + delta));
    if (nextCount !== value[key]) onChange?.({ ...value, [key]: nextCount });
  }

  const editor = (
    <div className={cn("space-y-5", compact && "pt-4")}>
      <section
        id={`${prefix}-people`}
        aria-labelledby={`${prefix}-people-heading`}
        className="rounded-xl border border-outline-variant/50 bg-white p-4 sm:p-5"
      >
        <h3
          id={`${prefix}-people-heading`}
          data-guest-selector-focus
          tabIndex={-1}
          className="font-display text-headline-sm text-on-surface"
        >
          People
        </h3>
        <p className="mt-1 font-body text-[13px] text-on-surface-variant">
          Who will be staying at {villaName}?
        </p>
        <div className="mt-3 divide-y divide-outline-variant/60">
          {PEOPLE.map((category) => (
            <CounterRow
              key={category.key}
              idPrefix={prefix}
              field={category.key}
              label={category.label}
              description={category.description}
              count={value[category.key]}
              minimum={category.min}
              error={errors[category.key]}
              reduceMotion={!!reduceMotion}
              onChange={updateCount}
            />
          ))}
        </div>
      </section>

      <section
        aria-labelledby={`${prefix}-pets-heading`}
        className="rounded-xl border border-outline-variant/50 bg-white p-4 sm:p-5"
      >
        <h3
          id={`${prefix}-pets-heading`}
          className="font-display text-headline-sm text-on-surface"
        >
          Pets
        </h3>
        <p className="mt-1 font-body text-[13px] text-on-surface-variant">
          Bringing your pets along?
        </p>
        <div className="mt-3">
          <CounterRow
            idPrefix={prefix}
            field="pets"
            label="Pets"
            description="Up to 2 pets"
            count={value.pets}
            minimum={0}
            maximum={2}
            error={errors.pets}
            reduceMotion={!!reduceMotion}
            onChange={updateCount}
          />
        </div>
      </section>

      <CapacitySection
        idPrefix={prefix}
        villaName={villaName}
        maxGuests={maxGuests}
        chargeableGuests={chargeableGuests}
        additionalGuests={additionalGuests}
        progressValue={progressValue}
        progressPercent={progressPercent}
        isKrib1={isKrib1}
        isOverCapacity={isOverCapacity}
        additionalGuestFee={additionalGuestFee}
        reduceMotion={!!reduceMotion}
      />
    </div>
  );

  if (!compact) return editor;

  const totalGuests = value.adults + value.children;
  const summary = [
    `${value.adults} adult${value.adults === 1 ? "" : "s"}`,
    `${value.children} child${value.children === 1 ? "" : "ren"}`,
    `${value.infants} infant${value.infants === 1 ? "" : "s"}`,
    `${value.pets} pet${value.pets === 1 ? "" : "s"}`,
  ].join(", ");

  return (
    <div>
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="font-body text-body-md font-medium text-on-surface">
            {totalGuests} {totalGuests === 1 ? "Guest" : "Guests"}
          </p>
          <p className="mt-0.5 truncate font-body text-[13px] text-on-surface-variant/70">
            {summary}
          </p>
        </div>
        <button
          type="button"
          onClick={() => setIsExpanded((expanded) => !expanded)}
          aria-expanded={isExpanded}
          aria-controls={`${prefix}-inline-editor`}
          className="shrink-0 rounded px-1 py-2 font-body text-[12px] font-semibold text-primary underline underline-offset-2 transition-colors hover:text-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
        >
          {isExpanded ? "Done" : "Change"}
        </button>
      </div>
      <motion.div
        id={`${prefix}-inline-editor`}
        initial={false}
        animate={{
          height: isExpanded ? "auto" : 0,
          opacity: isExpanded ? 1 : 0,
        }}
        transition={{ duration: reduceMotion ? 0 : 0.2 }}
        aria-hidden={!isExpanded}
        inert={!isExpanded}
        className={cn("overflow-hidden", !isExpanded && "pointer-events-none")}
      >
        {editor}
      </motion.div>
    </div>
  );
}

function CounterRow({
  idPrefix,
  field,
  label,
  description,
  count,
  minimum,
  maximum = Number.POSITIVE_INFINITY,
  error,
  reduceMotion,
  onChange,
}: {
  idPrefix: string;
  field: keyof GuestCount;
  label: string;
  description: string;
  count: number;
  minimum: number;
  maximum?: number;
  error?: string;
  reduceMotion: boolean;
  onChange: (field: keyof GuestCount, delta: number) => void;
}) {
  const errorId = `${idPrefix}-${field}-error`;
  const decrementDisabled = count <= minimum;
  const incrementDisabled = count >= maximum;

  return (
    <div className="py-4 first:pt-3 last:pb-0">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="font-body text-sm font-medium text-on-surface">{label}</p>
          <p className="mt-0.5 font-body text-[13px] leading-tight text-on-surface-variant/70">
            {description}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2 sm:gap-3">
          <button
            type="button"
            onClick={() => onChange(field, -1)}
            disabled={decrementDisabled}
            aria-label={`Decrease ${label.toLowerCase()}`}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? errorId : undefined}
            className={cn(
              "flex h-11 w-11 items-center justify-center rounded-full border transition-colors",
              "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 focus-visible:ring-offset-2",
              decrementDisabled
                ? "cursor-not-allowed border-outline/30 text-outline/40"
                : "cursor-pointer border-outline text-on-surface-variant hover:border-primary hover:text-primary active:scale-95",
            )}
          >
            <Minus size={16} aria-hidden="true" />
          </button>
          <motion.output
            key={count}
            initial={reduceMotion ? false : { opacity: 0.5, y: 3 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: reduceMotion ? 0 : 0.16 }}
            aria-live="polite"
            aria-label={`${count} ${label.toLowerCase()}`}
            className="w-7 text-center font-body text-body-md font-semibold tabular-nums text-on-surface"
          >
            {count}
          </motion.output>
          <button
            type="button"
            onClick={() => onChange(field, 1)}
            disabled={incrementDisabled}
            aria-label={`Increase ${label.toLowerCase()}`}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? errorId : undefined}
            className={cn(
              "flex h-11 w-11 items-center justify-center rounded-full border transition-colors",
              "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 focus-visible:ring-offset-2",
              incrementDisabled
                ? "cursor-not-allowed border-outline/30 text-outline/40"
                : "cursor-pointer border-outline text-on-surface-variant hover:border-primary hover:text-primary active:scale-95",
            )}
          >
            <Plus size={16} aria-hidden="true" />
          </button>
        </div>
      </div>
      {error && (
        <p id={errorId} className="mt-2 font-body text-[12px] text-error">
          {error}
        </p>
      )}
    </div>
  );
}

function CapacitySection({
  idPrefix,
  villaName,
  maxGuests,
  chargeableGuests,
  additionalGuests,
  progressValue,
  progressPercent,
  isKrib1,
  isOverCapacity,
  additionalGuestFee,
  reduceMotion,
}: {
  idPrefix: string;
  villaName: string;
  maxGuests: number;
  chargeableGuests: number;
  additionalGuests: number;
  progressValue: number;
  progressPercent: number;
  isKrib1: boolean;
  isOverCapacity: boolean;
  additionalGuestFee: number;
  reduceMotion: boolean;
}) {
  const status = !isOverCapacity
    ? chargeableGuests === maxGuests
      ? "Standard capacity reached"
      : "Within standard capacity"
    : isKrib1
      ? "Additional guests require admin approval."
      : "Above the listed capacity";

  return (
    <section
      aria-labelledby={`${idPrefix}-capacity-heading`}
      className={cn(
        "rounded-xl border p-4 sm:p-5",
        isOverCapacity
          ? "border-amber-200 bg-amber-50/70"
          : "border-outline-variant/50 bg-surface-container-low",
      )}
    >
      <h3
        id={`${idPrefix}-capacity-heading`}
        className="font-display text-headline-sm text-on-surface"
      >
        Guest capacity
      </h3>
      <p className="mt-1 font-body text-[13px] text-on-surface-variant">
        {villaName} · Adults and children count toward capacity; infants and
        pets do not.
      </p>

      <motion.div
        className="mt-4 h-2.5 overflow-hidden rounded-full bg-outline-variant/50"
        role="progressbar"
        aria-label={`${villaName} standard guest capacity`}
        aria-valuemin={0}
        aria-valuemax={maxGuests}
        aria-valuenow={progressValue}
        aria-valuetext={
          isOverCapacity
            ? `${chargeableGuests} guests, ${additionalGuests} above ${isKrib1 ? "standard" : "listed"} capacity`
            : `${chargeableGuests} of ${maxGuests} standard guests`
        }
      >
        <motion.div
          className={cn(
            "h-full rounded-full",
            isOverCapacity ? "bg-amber-500" : "bg-primary",
          )}
          initial={false}
          animate={{ width: `${progressPercent}%` }}
          transition={{ duration: reduceMotion ? 0 : 0.25, ease: "easeOut" }}
        />
      </motion.div>

      <div className="mt-3 flex flex-wrap items-baseline justify-between gap-2">
        <p className="font-body text-sm font-semibold text-on-surface">
          {isOverCapacity
            ? `${chargeableGuests} guests — ${additionalGuests} above ${isKrib1 ? "standard" : "listed"} capacity`
            : `${chargeableGuests} of ${maxGuests} standard guests`}
        </p>
        <p
          role="status"
          aria-live="polite"
          className={cn(
            "font-body text-[13px] font-medium",
            isOverCapacity ? "text-amber-800" : "text-on-surface-variant",
          )}
        >
          {status}
        </p>
      </div>

      {isOverCapacity && isKrib1 && additionalGuestFee > 0 && (
        <p className="mt-2 font-body text-[13px] text-amber-900">
          Additional guest fee: {formatPrice(additionalGuestFee)}
        </p>
      )}
    </section>
  );
}
