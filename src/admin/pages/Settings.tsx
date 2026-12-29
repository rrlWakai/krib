import { useState, useEffect } from "react";
import { motion } from "framer-motion";
import {
  Building2,
  Globe,
  Bell,
  BellOff,
  BellRing,
  Save,
  Smartphone,
  UserCheck,
  Volume2,
  VolumeX,
} from "lucide-react";
import { PageHeader } from "../components/PageHeader";
import { LoadingBlock, ErrorBlock } from "../components/AdminState";
import {
  useAdminQuery,
  useAdminMutation,
  invalidateAdminCache,
} from "../hooks/useAdminQuery";
import { fetchAdminUsers, fetchSiteSettingsAdmin } from "../services/api";
import { approveAdminUser, updateSiteSettings } from "../services/mutations";
import { useAuth } from "../../hooks/auth/useAuth";
import { clearSiteSettingsCache } from "../../services/api/settings";
import { useBrowserPush } from "../hooks/useBrowserPush";
import { useNotificationSound } from "../hooks/useNotificationSound";
import type {
  SiteSettings,
  BusinessSettings,
  SmsSettings,
  LegalSettings,
} from "../../services/api/settings";
import { cn } from "../../lib/cn";
import { ValidatedField } from "../../components/ui/ValidatedField";
import { validateGuestFieldsForDisplay } from "../../lib/guestValidationMessages";

function Field({
  id,
  label,
  value,
  onChange,
  error,
  onValidate,
  type = "text",
  textarea,
  placeholder,
}: {
  id: string;
  label: string;
  value: string | number;
  onChange: (value: string | number) => void;
  error?: string;
  onValidate: (id: string, value: string | number) => void;
  type?: string;
  textarea?: boolean;
  placeholder?: string;
}) {
  const controlClass = "w-full rounded-lg border border-[#ECECEC] bg-white px-3.5 py-2.5 font-body text-[13px] text-[#0A1F44] outline-none transition-colors focus:border-[#0A1F44]";
  const maxLength = id === "privacy_policy" || id === "terms_conditions"
    ? 50_000
    : id === "sender_name"
      ? 11
      : id === "business_name"
        ? 100
        : 1000;

  return (
    <ValidatedField
      id={id}
      label={label}
      error={error}
      className={controlClass}
      labelClassName="mb-1.5 block font-body text-[12px] font-medium text-[#0A1F44]"
    >
      {(control) => {
        const handleChange = (next: string | number) => {
          onChange(next);
          if (error) onValidate(id, next);
        };
        return textarea ? (
          <textarea
            {...control}
            value={String(value)}
            onChange={(event) => handleChange(event.target.value)}
            onBlur={() => onValidate(id, value)}
            placeholder={placeholder}
            maxLength={maxLength}
            rows={8}
            className={`${control.className} resize-y`}
          />
        ) : (
          <input
            {...control}
            type={type}
            value={String(value)}
            onChange={(event) =>
              handleChange(
                type === "number"
                  ? event.target.value === ""
                    ? ""
                    : Number(event.target.value)
                  : event.target.value,
              )
            }
            onBlur={() => onValidate(id, value)}
            placeholder={placeholder}
            maxLength={maxLength}
            autoComplete={id === "email" ? "email" : id === "phone" || id === "owner_mobile" ? "tel" : undefined}
            inputMode={id === "phone" || id === "owner_mobile" ? "tel" : type === "number" ? "decimal" : undefined}
            className={control.className}
          />
        );
      }}
    </ValidatedField>
  );
}

type SettingsSection = "business" | "sms" | "legal";
type SettingFieldErrors = Record<string, string>;

function validateSettingField(
  field: string,
  value: unknown,
): string | null {
  const maxChars = field === "privacy_policy" || field === "terms_conditions"
    ? 50_000
    : field === "sender_name"
      ? 11
      : field === "business_name"
        ? 100
        : 1000;
  if (typeof value === "string" && value.length > maxChars) {
    return field === "sender_name"
      ? "Sender name must be 11 characters or fewer."
      : `This field must be ${maxChars.toLocaleString()} characters or fewer.`;
  }

  if (field === "business_name" && (
    typeof value !== "string" || value.trim().length < 2 || value.trim().length > 100
  )) return "Business name must contain 2 to 100 characters.";

  if (field === "email" && value !== "") {
    return typeof value === "string"
      ? validateGuestFieldsForDisplay({ email: value.trim() }).email ?? null
      : "Please enter a valid email address.";
  }

  if ((field === "phone" || field === "owner_mobile") && value !== "") {
    return typeof value === "string"
      ? validateGuestFieldsForDisplay({ phone: value }).phone ?? null
      : "Please enter a valid phone number.";
  }

  if (field === "party_fee" && (
    typeof value !== "number" || !Number.isFinite(value) || value < 0
  )) return "Party fee must be a zero or positive number.";

  if (field === "sender_name" && (
    typeof value !== "string" || !value.trim() || value.trim().length > 11
  )) return "Sender name must be 1 to 11 characters.";

  if (["facebook", "instagram", "website", "map_url"].includes(field) && value) {
    try {
      const url = new URL(String(value));
      if (url.protocol !== "http:" && url.protocol !== "https:") throw new Error();
    } catch {
      return "Enter a valid http or https URL.";
    }
  }

  return null;
}

function validateSection(
  section: SettingsSection,
  value:
    | Partial<BusinessSettings>
    | Partial<SmsSettings>
    | Partial<LegalSettings>,
): SettingFieldErrors {
  const errors: SettingFieldErrors = {};
  for (const [field, fieldValue] of Object.entries(value)) {
    const message = validateSettingField(field, fieldValue);
    if (message) errors[field] = message;
  }
  if (section === "business") {
    const business = value as Partial<BusinessSettings>;
    if (!business.business_name?.trim()) {
      errors.business_name = "Business name must contain 2 to 100 characters.";
    }
    if (business.party_fee === undefined) {
      errors.party_fee = "Party fee must be a zero or positive number.";
    }
  }
  if (section === "sms" && !(value as Partial<SmsSettings>).sender_name?.trim()) {
    errors.sender_name = "Sender name must be 1 to 11 characters.";
  }
  return errors;
}

export default function SettingsPage() {
  const { admin } = useAuth();
  const settingsQuery = useAdminQuery("site-settings", fetchSiteSettingsAdmin, {
    ttlMs: 5_000,
  });
  const adminUsersQuery = useAdminQuery("admin-users", fetchAdminUsers, {
    enabled: admin?.role === "owner",
  });

  const [business, setBusiness] = useState<Partial<BusinessSettings>>({});
  const [sms, setSms] = useState<Partial<SmsSettings>>({});
  const [legal, setLegal] = useState<Partial<LegalSettings>>({});
  const [initialSettings, setInitialSettings] = useState<{
    business: Partial<BusinessSettings>;
    sms: Partial<SmsSettings>;
    legal: Partial<LegalSettings>;
  }>({ business: {}, sms: {}, legal: {} });
  const [savedSection, setSavedSection] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<SettingFieldErrors>({});

  useEffect(() => {
    if (settingsQuery.data) {
      const nextSettings = {
        business: settingsQuery.data.business ?? {},
        sms: settingsQuery.data.sms ?? {},
        legal: settingsQuery.data.legal ?? {},
      };
      setBusiness(nextSettings.business);
      setSms(nextSettings.sms);
      setLegal(nextSettings.legal);
      setInitialSettings(nextSettings);
    }
  }, [settingsQuery.data]);

  const businessMutation = useAdminMutation<
    Partial<BusinessSettings>,
    SiteSettings
  >(async (payload) => updateSiteSettings({ business: payload }));
  const smsMutation = useAdminMutation<Partial<SmsSettings>, SiteSettings>(
    async (payload) => updateSiteSettings({ sms: payload }),
  );
  const legalMutation = useAdminMutation<Partial<LegalSettings>, SiteSettings>(
    async (payload) => updateSiteSettings({ legal: payload }),
  );
  const approvalMutation = useAdminMutation<string, { id: string }>(
    approveAdminUser,
  );

  function sectionValue(section: SettingsSection) {
    if (section === "business") return business;
    if (section === "sms") return sms;
    return legal;
  }

  function sectionIsDirty(section: SettingsSection) {
    return (
      JSON.stringify(sectionValue(section)) !==
      JSON.stringify(initialSettings[section])
    );
  }

  function resetSection(section: SettingsSection) {
    if (section === "business") setBusiness(initialSettings.business);
    if (section === "sms") setSms(initialSettings.sms);
    if (section === "legal") setLegal(initialSettings.legal);
    setFieldErrors((previous) => {
      const next = { ...previous };
      const sectionFields = section === "business"
        ? ["business_name", "tagline", "phone", "email", "facebook", "instagram", "website", "address", "map_url", "check_in_time", "check_out_time", "party_fee"]
        : section === "sms"
          ? ["owner_mobile", "sender_name"]
          : ["privacy_policy", "terms_conditions"];
      for (const field of sectionFields) delete next[field];
      return next;
    });
    setSavedSection(null);
  }

  function validateAndSetFieldError(field: string, value: string | number | undefined) {
    const message = validateSettingField(field, value);
    setFieldErrors((previous) => {
      const next = { ...previous };
      if (message) next[field] = message;
      else delete next[field];
      return next;
    });
  }

  async function saveSection(section: SettingsSection) {
    setSavedSection(null);
    const value = sectionValue(section);
    if (!sectionIsDirty(section)) return;
    const errors = validateSection(section, value);
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) {
      document.getElementById(Object.keys(errors)[0])?.focus();
      return;
    }
    let result;
    if (section === "business")
      result = await businessMutation.mutate(
        value as Partial<BusinessSettings>,
      );
    if (section === "sms")
      result = await smsMutation.mutate(value as Partial<SmsSettings>);
    if (section === "legal")
      result = await legalMutation.mutate(value as Partial<LegalSettings>);
    if (result?.error?.fields) {
      setFieldErrors(result.error.fields);
      document.getElementById(Object.keys(result.error.fields)[0])?.focus();
      return;
    }
    if (result?.data) {
      const nextSettings = {
        business: result.data.business ?? {},
        sms: result.data.sms ?? {},
        legal: result.data.legal ?? {},
      };
      setBusiness(nextSettings.business);
      setSms(nextSettings.sms);
      setLegal(nextSettings.legal);
      setInitialSettings(nextSettings);
      clearSiteSettingsCache();
      setSavedSection(section);
      setTimeout(() => setSavedSection(null), 2000);
    }
  }

  if (settingsQuery.loading && !settingsQuery.data) {
    return (
      <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
        <PageHeader title="Settings" subtitle="Business configuration" />
        <LoadingBlock />
      </motion.div>
    );
  }

  if (settingsQuery.error && !settingsQuery.data) {
    return (
      <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
        <PageHeader title="Settings" subtitle="Business configuration" />
        <ErrorBlock
          message={settingsQuery.error}
          onRetry={settingsQuery.refetch}
        />
      </motion.div>
    );
  }

  const sectionSaving = {
    business: businessMutation.loading,
    sms: smsMutation.loading,
    legal: legalMutation.loading,
  };
  const sectionError =
    businessMutation.error ?? smsMutation.error ?? legalMutation.error;

  const pendingAdmins =
    adminUsersQuery.data?.filter((candidate) => !candidate.is_active) ?? [];

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.3 }}
    >
      <PageHeader title="Settings" subtitle="Business configuration" />

      {sectionError && (
        <div className="mb-5 rounded-lg border border-red-200 bg-red-50 px-4 py-3">
          <p className="font-body text-[13px] text-red-700">{sectionError}</p>
        </div>
      )}

      {admin?.role === "owner" && (
        <section className="mb-5 rounded-lg border border-[#ECECEC] bg-white p-5">
          <div className="mb-4 flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-full bg-[#f0f2f7]">
              <UserCheck size={16} className="text-[#0A1F44]" />
            </div>
            <div>
              <h2 className="font-display text-[16px] font-medium text-[#0A1F44]">
                Admin Account Approval
              </h2>
              <p className="font-body text-[12px] text-[#757575]">
                Activate new administrator accounts after verifying the request.
              </p>
            </div>
          </div>
          {adminUsersQuery.error && (
            <p className="mb-3 font-body text-[13px] text-red-700">
              {adminUsersQuery.error}
            </p>
          )}
          {approvalMutation.error && (
            <p className="mb-3 font-body text-[13px] text-red-700">
              {approvalMutation.error}
            </p>
          )}
          {pendingAdmins.length === 0 ? (
            <p className="font-body text-[13px] text-[#757575]">
              No accounts are waiting for approval.
            </p>
          ) : (
            <div className="space-y-3">
              {pendingAdmins.map((candidate) => (
                <div
                  key={candidate.id}
                  className="flex flex-col gap-3 rounded-lg border border-[#ECECEC] p-3 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div>
                    <p className="font-body text-[13px] font-medium text-[#0A1F44]">
                      {candidate.full_name}
                    </p>
                    <p className="font-body text-[12px] text-[#757575]">
                      Pending administrator account
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={approvalMutation.loading}
                    onClick={() =>
                      approvalMutation.mutate(candidate.id).then((result) => {
                        if (result.data) invalidateAdminCache("admin-users");
                        adminUsersQuery.refetch();
                      })
                    }
                    className="min-h-[36px] rounded-lg bg-[#0A1F44] px-3 font-body text-[12px] font-medium text-white disabled:opacity-50"
                  >
                    {approvalMutation.loading
                      ? "Activating..."
                      : "Activate Account"}
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      <div className="flex flex-col gap-5">
        {/* Business Information */}
        <section className="border border-[#ECECEC] rounded-lg bg-white p-5">
          <div className="mb-4 flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-full bg-[#f0f2f7]">
              <Building2 size={16} className="text-[#0A1F44]" />
            </div>
            <div className="flex-1">
              <h2 className="font-display text-[16px] font-medium text-[#0A1F44]">
                Business Information
              </h2>
              <p className="font-body text-[12px] text-[#757575]">
                Name, contact details, and stay times. Shown across the public
                website.
              </p>
            </div>
            <SaveButton
              saving={sectionSaving.business}
              saved={savedSection === "business"}
              dirty={sectionIsDirty("business")}
              onReset={() => resetSection("business")}
              onClick={() => saveSection("business")}
            />
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <Field
              id="business_name"
              label="Business Name"
              value={business.business_name ?? ""}
              error={fieldErrors.business_name}
              onValidate={validateAndSetFieldError}
              onChange={(v) =>
                setBusiness({ ...business, business_name: String(v) })
              }
            />
            <Field
              id="tagline"
              label="Tagline"
              value={business.tagline ?? ""}
              error={fieldErrors.tagline}
              onValidate={validateAndSetFieldError}
              onChange={(v) => setBusiness({ ...business, tagline: String(v) })}
            />
            <Field
              id="phone"
              label="Phone"
              value={business.phone ?? ""}
              error={fieldErrors.phone}
              onValidate={validateAndSetFieldError}
              onChange={(v) => setBusiness({ ...business, phone: String(v) })}
            />
            <Field
              id="email"
              label="Email"
              type="email"
              value={business.email ?? ""}
              error={fieldErrors.email}
              onValidate={validateAndSetFieldError}
              onChange={(v) => setBusiness({ ...business, email: String(v) })}
            />
            <Field
              id="facebook"
              label="Facebook URL"
              value={business.facebook ?? ""}
              error={fieldErrors.facebook}
              onValidate={validateAndSetFieldError}
              onChange={(v) =>
                setBusiness({ ...business, facebook: String(v) })
              }
            />
            <Field
              id="instagram"
              label="Instagram URL"
              value={business.instagram ?? ""}
              error={fieldErrors.instagram}
              onValidate={validateAndSetFieldError}
              onChange={(v) =>
                setBusiness({ ...business, instagram: String(v) })
              }
            />
            <Field
              id="website"
              label="Website"
              value={business.website ?? ""}
              error={fieldErrors.website}
              onValidate={validateAndSetFieldError}
              onChange={(v) => setBusiness({ ...business, website: String(v) })}
            />
            <Field
              id="address"
              label="Address"
              value={business.address ?? ""}
              error={fieldErrors.address}
              onValidate={validateAndSetFieldError}
              onChange={(v) => setBusiness({ ...business, address: String(v) })}
            />
            <Field
              id="map_url"
              label="Map URL"
              value={business.map_url ?? ""}
              error={fieldErrors.map_url}
              onValidate={validateAndSetFieldError}
              onChange={(v) => setBusiness({ ...business, map_url: String(v) })}
            />
            <Field
              id="check_in_time"
              label="Check-in Time"
              value={business.check_in_time ?? ""}
              error={fieldErrors.check_in_time}
              onValidate={validateAndSetFieldError}
              onChange={(v) =>
                setBusiness({ ...business, check_in_time: String(v) })
              }
            />
            <Field
              id="check_out_time"
              label="Check-out Time"
              value={business.check_out_time ?? ""}
              error={fieldErrors.check_out_time}
              onValidate={validateAndSetFieldError}
              onChange={(v) =>
                setBusiness({ ...business, check_out_time: String(v) })
              }
            />
            <Field
              id="party_fee"
              label="Party Fee (₱)"
              type="number"
              value={business.party_fee ?? ""}
              error={fieldErrors.party_fee}
              onValidate={validateAndSetFieldError}
              onChange={(v) =>
                setBusiness({
                  ...business,
                  party_fee: v === "" ? undefined : Number(v),
                })
              }
            />
          </div>
        </section>

        {/* SMS */}
        <section className="border border-[#ECECEC] rounded-lg bg-white p-5">
          <div className="mb-4 flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-full bg-[#f0f2f7]">
              <Smartphone size={16} className="text-[#0A1F44]" />
            </div>
            <div className="flex-1">
              <h2 className="font-display text-[16px] font-medium text-[#0A1F44]">
                SMS Notifications
              </h2>
              <p className="font-body text-[12px] text-[#757575]">
                Automatic SMS to you and your guests on reservation events.
              </p>
            </div>
            <SaveButton
              saving={sectionSaving.sms}
              saved={savedSection === "sms"}
              dirty={sectionIsDirty("sms")}
              onReset={() => resetSection("sms")}
              onClick={() => saveSection("sms")}
            />
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <Field
              id="owner_mobile"
              label="Owner Mobile (receiver)"
              value={sms.owner_mobile ?? ""}
              error={fieldErrors.owner_mobile}
              onValidate={validateAndSetFieldError}
              onChange={(v) => setSms({ ...sms, owner_mobile: String(v) })}
            />
            <Field
              id="sender_name"
              label="Sender Name"
              value={sms.sender_name ?? ""}
              error={fieldErrors.sender_name}
              onValidate={validateAndSetFieldError}
              onChange={(v) => setSms({ ...sms, sender_name: String(v) })}
            />
            <div className="flex items-center justify-between gap-3 self-end rounded-lg border border-[#ECECEC] px-4 py-2.5">
              <div>
                <p className="font-body text-[13px] font-medium text-[#0A1F44]">
                  Automatic SMS enabled
                </p>
                <p className="font-body text-[11px] text-[#757575]">
                  Send owner &amp; guest SMS on transitions
                </p>
              </div>
              <button
                onClick={() =>
                  setSms({ ...sms, enabled: sms.enabled === false })
                }
                className={cn(
                  "relative inline-flex h-7 w-11 shrink-0 items-center rounded-full transition-colors duration-200",
                  sms.enabled !== false ? "bg-[#0A1F44]" : "bg-[#ECECEC]",
                )}
                role="switch"
                aria-checked={sms.enabled !== false}
              >
                <span
                  className={cn(
                    "inline-block h-5 w-5 rounded-full bg-white shadow-sm transition-transform duration-200",
                    sms.enabled !== false
                      ? "translate-x-[22px]"
                      : "translate-x-[2px]",
                  )}
                />
              </button>
            </div>
          </div>

          <div className="mt-4 flex items-center gap-3 rounded-lg bg-[#FAFAFA] p-4">
            {sms.enabled !== false ? (
              <Bell size={14} className="shrink-0 text-[#0A1F44]" />
            ) : (
              <BellOff size={14} className="shrink-0 text-[#757575]" />
            )}
            <p className="font-body text-[12px] text-[#757575]">
              {sms.enabled !== false
                ? "Guests will receive SMS on approval, decline, and cancellation. You will receive SMS for new reservations and guest cancellations."
                : "Automatic SMS is turned off. Manual SMS from the reservation page still works."}
            </p>
          </div>
        </section>

        <BrowserNotificationsSection />

        <NotificationSoundSection />

        {/* Legal */}
        <section className="border border-[#ECECEC] rounded-lg bg-white p-5">
          <div className="mb-4 flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-full bg-[#f0f2f7]">
              <Globe size={16} className="text-[#0A1F44]" />
            </div>
            <div className="flex-1">
              <h2 className="font-display text-[16px] font-medium text-[#0A1F44]">
                Legal Documents
              </h2>
              <p className="font-body text-[12px] text-[#757575]">
                Privacy notice and terms shown in the booking flow. Markdown
                supported.
              </p>
            </div>
            <SaveButton
              saving={sectionSaving.legal}
              saved={savedSection === "legal"}
              dirty={sectionIsDirty("legal")}
              onReset={() => resetSection("legal")}
              onClick={() => saveSection("legal")}
            />
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <Field
              id="privacy_policy"
              label="Privacy Policy"
              textarea
              value={legal.privacy_policy ?? ""}
              error={fieldErrors.privacy_policy}
              onValidate={validateAndSetFieldError}
              onChange={(v) =>
                setLegal({ ...legal, privacy_policy: String(v) })
              }
            />
            <Field
              id="terms_conditions"
              label="Terms & Conditions"
              textarea
              value={legal.terms_conditions ?? ""}
              error={fieldErrors.terms_conditions}
              onValidate={validateAndSetFieldError}
              onChange={(v) =>
                setLegal({ ...legal, terms_conditions: String(v) })
              }
            />
          </div>
        </section>
      </div>
    </motion.div>
  );
}

function BrowserNotificationsSection() {
  const {
    supported,
    status,
    subscribing,
    unsubscribing,
    error,
    enable,
    disable,
  } = useBrowserPush();

  const statusMeta: Record<string, { label: string; color: string }> = {
    unsupported: {
      label: "Not supported on this browser",
      color: "text-red-600",
    },
    idle: { label: "Not enabled", color: "text-[#757575]" },
    granted: { label: "Permission granted — not enabled", color: "text-[#757575]" },
    denied: { label: "Permission denied", color: "text-red-600" },
    enabled: { label: "Enabled", color: "text-[#2F6B3B]" },
  };

  const meta = statusMeta[status] ?? statusMeta.idle;

  return (
    <section className="border border-[#ECECEC] rounded-lg bg-white p-5">
      <div className="mb-4 flex items-center gap-3">
        <div className="flex h-9 w-9 items-center justify-center rounded-full bg-[#f0f2f7]">
          <BellRing size={16} className="text-[#0A1F44]" />
        </div>
        <div className="flex-1">
          <h2 className="font-display text-[16px] font-medium text-[#0A1F44]">
            Browser Notifications
          </h2>
          <p className="font-body text-[12px] text-[#757575]">
            Get push alerts in this browser when a new reservation is submitted.
          </p>
        </div>
      </div>

      {!supported ? (
        <div className="flex items-center gap-3 rounded-lg bg-[#FAFAFA] p-4">
          <BellOff size={14} className="shrink-0 text-[#757575]" />
          <p className="font-body text-[12px] text-[#757575]">
            Your browser does not support push notifications. Use a recent
            version of Chrome, Edge, Firefox, or Safari.
          </p>
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-[#FAFAFA] p-4">
            <div className="flex items-center gap-3">
              {status === "enabled" ? (
                <Bell size={14} className="shrink-0 text-[#2F6B3B]" />
              ) : status === "denied" ? (
                <BellOff size={14} className="shrink-0 text-red-600" />
              ) : (
                <Bell size={14} className="shrink-0 text-[#C9A227]" />
              )}
              <p className={cn("font-body text-[12px] font-medium", meta.color)}>
                {meta.label}
              </p>
            </div>
            {status === "enabled" ? (
              <button
                onClick={() => void disable()}
                disabled={unsubscribing}
                className="min-h-[36px] rounded-lg border border-[#ECECEC] px-4 font-body text-[12px] font-medium text-[#757575] transition-colors hover:bg-[#FAFAFA] disabled:opacity-50"
              >
                {unsubscribing ? "Disabling…" : "Disable"}
              </button>
            ) : (
              <button
                onClick={() => void enable()}
                disabled={subscribing || status === "denied"}
                className="min-h-[36px] rounded-lg bg-[#0A1F44] px-4 font-body text-[12px] font-medium text-white transition-opacity disabled:opacity-50"
              >
                {subscribing ? "Enabling…" : "Enable Notifications"}
              </button>
            )}
          </div>

          {status === "denied" && (
            <p className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 font-body text-[12px] text-amber-800">
              Notifications are blocked in your browser. Enable them in your
              browser's site settings to receive browser push alerts. You can
              still use the dashboard — new reservations will appear in the
              notification bell.
            </p>
          )}

          {error && (
            <p className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 font-body text-[12px] text-red-700">
              {error}
            </p>
          )}
        </div>
      )}
    </section>
  );
}

function NotificationSoundSection() {
  const { enabled, setSoundEnabled, testSound } = useNotificationSound();

  return (
    <section className="border border-[#ECECEC] rounded-lg bg-white p-5">
      <div className="mb-4 flex items-center gap-3">
        <div className="flex h-9 w-9 items-center justify-center rounded-full bg-[#f0f2f7]">
          <Volume2 size={16} className="text-[#0A1F44]" />
        </div>
        <div className="flex-1">
          <h2 className="font-display text-[16px] font-medium text-[#0A1F44]">
            New Reservation Sound
          </h2>
          <p className="font-body text-[12px] text-[#757575]">
            Play a sound in this browser when a new reservation notification
            arrives in the admin dashboard.
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-[#FAFAFA] p-4">
        <div className="flex items-center gap-3">
          {enabled ? (
            <Volume2 size={14} className="shrink-0 text-[#0A1F44]" />
          ) : (
            <VolumeX size={14} className="shrink-0 text-[#757575]" />
          )}
          <div>
            <p className="font-body text-[13px] font-medium text-[#0A1F44]">
              Notification Sound
            </p>
            <p className="font-body text-[11px] text-[#757575]">
              {enabled
                ? "On — new reservations play a sound in this browser"
                : "Off — new reservations are silent in this browser"}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={testSound}
            className="min-h-[36px] rounded-lg border border-[#ECECEC] bg-white px-4 font-body text-[12px] font-medium text-[#0A1F44] transition-colors hover:bg-[#FAFAFA]"
          >
            Test Sound
          </button>
          <button
            type="button"
            onClick={() => setSoundEnabled(enabled === false)}
            className={cn(
              "relative inline-flex h-7 w-11 shrink-0 items-center rounded-full transition-colors duration-200",
              enabled ? "bg-[#0A1F44]" : "bg-[#ECECEC]",
            )}
            role="switch"
            aria-checked={enabled}
            aria-label="Toggle notification sound"
          >
            <span
              className={cn(
                "inline-block h-5 w-5 rounded-full bg-white shadow-sm transition-transform duration-200",
                enabled ? "translate-x-[22px]" : "translate-x-[2px]",
              )}
            />
          </button>
        </div>
      </div>
    </section>
  );
}

function SaveButton({
  saving,
  saved,
  dirty,
  onClick,
  onReset,
}: {
  saving: boolean;
  saved: boolean;
  dirty: boolean;
  onClick: () => void;
  onReset: () => void;
}) {
  return (
    <div className="flex items-center gap-2">
      {dirty && (
        <button
          onClick={onReset}
          disabled={saving}
          className="min-h-[40px] rounded-lg border border-[#ECECEC] px-3 py-1.5 font-body text-[12px] font-medium text-[#757575] transition-colors hover:bg-[#FAFAFA] disabled:opacity-50"
        >
          Reset
        </button>
      )}
      <button
        onClick={onClick}
        disabled={saving || !dirty}
        className={cn(
          "flex min-h-[40px] items-center justify-center gap-2 rounded-lg border px-4 py-1.5 font-body text-[12px] font-medium transition-colors disabled:opacity-50",
          saved
            ? "border-[#7FAE87] bg-[#F0F7F1] text-[#2F6B3B]"
            : "border-[#0A1F44] text-[#0A1F44] hover:bg-[#f0f2f7]",
        )}
      >
        <Save size={13} />
        {saving ? "Saving..." : saved ? "Saved" : "Save"}
      </button>
    </div>
  );
}
