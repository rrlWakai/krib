import { useEffect, useState } from "react";
import { motion } from "framer-motion";
import { Camera, Check, KeyRound, Mail, Save, Trash2, UserRound } from "lucide-react";
import { PageHeader } from "../components/PageHeader";
import { useAuth } from "../../hooks/auth/useAuth";
import { getSupabaseClient } from "../../lib/supabase/client";
import {
  getStorageObjectPathFromUrl,
  isSupportedAvatarFile,
  isSupportedAvatarUrl,
  normalizeAvatarExtension,
} from "../../lib/supabase/helpers";
import { validateGuestFieldsForDisplay } from "../../lib/guestValidationMessages";
import { ValidatedField } from "../../components/ui/ValidatedField";

type Notice = {
  section: "profile" | "email" | "password";
  type: "success" | "error";
  message: string;
} | null;

const MAX_AVATAR_SIZE = 5 * 1024 * 1024;

function profileNameFrom(userName: unknown, adminName: string | undefined) {
  return typeof userName === "string" && userName.trim()
    ? userName
    : (adminName ?? "");
}

function SaveButton({
  loading,
  children,
}: {
  loading: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      type="submit"
      disabled={loading}
      className="flex min-h-[40px] items-center justify-center gap-2 rounded-lg border border-[#0A1F44] px-4 py-1.5 font-body text-[12px] font-medium text-[#0A1F44] transition-colors hover:bg-[#f0f2f7] disabled:opacity-50"
    >
      <Save size={13} />
      {loading ? "Saving…" : children}
    </button>
  );
}

export default function ProfilePage() {
  const { user, admin } = useAuth();
  const supabase = getSupabaseClient();
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [avatarFile, setAvatarFile] = useState<File | null>(null);
  const [avatarPreview, setAvatarPreview] = useState("");
  const [avatarError, setAvatarError] = useState(false);
  const [avatarFieldError, setAvatarFieldError] = useState("");
  const [saving, setSaving] = useState<"profile" | "email" | "password" | null>(
    null,
  );
  const [notice, setNotice] = useState<Notice>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [removing, setRemoving] = useState(false);
  // Mirrors the latest known avatar URL so the UI reflects upload/removal
  // immediately (AuthContext does not re-sync user metadata on
  // USER_UPDATED, so user.user_metadata can be stale within a session).
  const [localAvatarUrl, setLocalAvatarUrl] = useState<string | null>(null);

  const savedAvatar =
    localAvatarUrl ??
    (typeof user?.user_metadata?.avatar_url === "string"
      ? user.user_metadata.avatar_url
      : "");
  const hasSavedAvatar = savedAvatar !== "";
  const activeAvatar =
    avatarPreview || (isSupportedAvatarUrl(savedAvatar) ? savedAvatar : "");

  useEffect(() => {
    setDisplayName(
      profileNameFrom(user?.user_metadata?.full_name, admin?.full_name),
    );
    setEmail(user?.email ?? "");
  }, [user?.id, user?.email, user?.user_metadata?.full_name, admin?.full_name]);

  useEffect(
    () => () => {
      if (avatarPreview) URL.revokeObjectURL(avatarPreview);
    },
    [avatarPreview],
  );

  function setFeedback(next: Notice) {
    setNotice(next);
  }

  function setFieldError(field: string, message: string | null) {
    setFieldErrors((previous) => {
      const next = { ...previous };
      if (message) next[field] = message;
      else delete next[field];
      return next;
    });
  }

  function validatePasswordField(
    field: "current_password" | "new_password" | "confirm_password",
    value: string,
    nextPassword = newPassword,
  ): string | null {
    if (field === "current_password") {
      return value.trim() ? null : "Enter your current password.";
    }
    if (field === "new_password") {
      return value.length >= 8 && /[a-z]/.test(value) && /[A-Z]/.test(value) && /\d/.test(value)
        ? null
        : "Use at least 8 characters with uppercase, lowercase, and a number.";
    }
    if (!value) return "Confirm your new password.";
    return value === nextPassword ? null : "New password and confirmation do not match.";
  }

  async function saveProfile(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = displayName.trim();
    const nameError = name.length < 2 || name.length > 100
      ? "Display name must contain 2 to 100 characters."
      : null;
    setFieldError("display_name", nameError);
    if (nameError) {
      document.getElementById("display_name")?.focus();
      return;
    }
    if (!user) return;

    setSaving("profile");
    setFeedback(null);
    try {
      const { error } = await supabase.auth.updateUser({
        data: { ...user.user_metadata, full_name: name },
      });
      setFeedback(
        error
          ? { section: "profile", type: "error", message: error.message }
          : {
              section: "profile",
              type: "success",
              message: "Display name saved.",
            },
      );
    } catch {
      setFeedback({
        section: "profile",
        type: "error",
        message: "Unable to update your display name. Please try again.",
      });
    } finally {
      setSaving(null);
    }
  }

  async function chooseAvatar(file: File | null) {
    if (!file) return;

    if (!isSupportedAvatarFile(file) || file.size > MAX_AVATAR_SIZE) {
      setAvatarFieldError("Choose a JPG, PNG, WebP, or AVIF image no larger than 5 MB.");
      document.getElementById("avatar_file")?.focus();
      return;
    }

    if (avatarPreview) URL.revokeObjectURL(avatarPreview);
    setAvatarFieldError("");
    setAvatarError(false);
    setAvatarFile(file);
    setAvatarPreview(URL.createObjectURL(file));
  }

  async function uploadAvatar() {
    if (!user || !avatarFile) return;
    setSaving("profile");
    setFeedback(null);

    const originalPath = getStorageObjectPathFromUrl(savedAvatar);
    if (originalPath && originalPath.startsWith(`admin-avatars/${user.id}/`)) {
      await supabase.storage.from("villa-gallery").remove([originalPath]);
    }

    const extension = normalizeAvatarExtension(
      avatarFile.type || avatarFile.name,
      "jpg",
    );
    const path = `admin-avatars/${user.id}/avatar-${Date.now()}.${extension}`;

    const { error: uploadError } = await supabase.storage
      .from("villa-gallery")
      .upload(path, avatarFile, {
        contentType: avatarFile.type || "image/jpeg",
        upsert: false,
      });

    if (uploadError) {
      setSaving(null);
      setFeedback({
        section: "profile",
        type: "error",
        message: uploadError.message,
      });
      return;
    }

    const { data } = supabase.storage.from("villa-gallery").getPublicUrl(path);
    const { error: updateError } = await supabase.auth.updateUser({
      data: { ...user.user_metadata, avatar_url: data.publicUrl },
    });
    setSaving(null);
    setFeedback(
      updateError
        ? { section: "profile", type: "error", message: updateError.message }
        : {
            section: "profile",
            type: "success",
            message: "Profile photo updated.",
          },
    );

    if (!updateError) {
      setLocalAvatarUrl(data.publicUrl);
      setAvatarFile(null);
      setAvatarError(false);
    }
  }

  async function removeAvatar() {
    if (!user || !savedAvatar || removing) return;
    const confirmed = window.confirm(
      "Remove your profile photo? This cannot be undone.",
    );
    if (!confirmed) return;

    setRemoving(true);
    setFeedback(null);

    // 1. Delete the stored file first so the metadata reference is only
    // cleared once the object is actually gone (avoids user metadata
    // pointing at a missing file). Storage delete errors abort before
    // touching metadata, leaving the current avatar fully intact.
    const storagePath = getStorageObjectPathFromUrl(savedAvatar);
    if (storagePath && storagePath.startsWith(`admin-avatars/${user.id}/`)) {
      const { error: removeError } = await supabase.storage
        .from("villa-gallery")
        .remove([storagePath]);
      if (removeError) {
        setRemoving(false);
        setFeedback({
          section: "profile",
          type: "error",
          message:
            "Could not delete the photo file. Your profile photo is unchanged.",
        });
        return;
      }
    }
    // If no storage path can be derived from the saved URL, skip the file
    // delete and just clear the reference below.

    // 2. Clear the avatar reference from user metadata.
    const { error: updateError } = await supabase.auth.updateUser({
      data: { ...user.user_metadata, avatar_url: null },
    });

    if (updateError) {
      // The file is already gone but the reference is still set; the UI
      // degrades to the initials placeholder via the image onError handler
      // and the user can safely retry (remove() on a missing file is a
      // no-op success).
      setRemoving(false);
      setFeedback({
        section: "profile",
        type: "error",
        message:
          "The photo file was deleted, but the profile reference could not be cleared. Please try removing again.",
      });
      return;
    }

    // 3. Reflect the removal immediately: drop any pending preview and
    // fall back to the initials placeholder.
    if (avatarPreview) URL.revokeObjectURL(avatarPreview);
    setLocalAvatarUrl("");
    setAvatarPreview("");
    setAvatarFile(null);
    setAvatarError(false);
    setRemoving(false);
    setFeedback({
      section: "profile",
      type: "success",
      message: "Profile photo removed.",
    });
  }

  async function saveEmail(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const nextEmail = email.trim().toLowerCase();
    const emailError = validateGuestFieldsForDisplay({ email: nextEmail }).email;
    if (emailError) {
      setFieldError("email", emailError);
      document.getElementById("email")?.focus();
      return;
    }
    if (nextEmail === user?.email) {
      setFieldError("email", "Enter a different email address to update it.");
      document.getElementById("email")?.focus();
      return;
    }

    setFieldError("email", null);
    setSaving("email");
    setFeedback(null);
    try {
      const { error } = await supabase.auth.updateUser({ email: nextEmail });
      setFeedback(
        error
          ? { section: "email", type: "error", message: error.message }
          : {
              section: "email",
              type: "success",
              message:
                "Confirmation email sent. Your email changes after you confirm it.",
            },
      );
    } catch {
      setFeedback({
        section: "email",
        type: "error",
        message: "Unable to update your email. Please try again.",
      });
    } finally {
      setSaving(null);
    }
  }

  async function savePassword(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!user?.email) return;
    const errors: Record<string, string> = {};
    for (const [field, value] of [
      ["current_password", currentPassword],
      ["new_password", newPassword],
      ["confirm_password", confirmPassword],
    ] as const) {
      const message = validatePasswordField(field, value, newPassword);
      if (message) errors[field] = message;
    }
    setFieldErrors((previous) => {
      const next = { ...previous };
      for (const field of ["current_password", "new_password", "confirm_password"]) {
        delete next[field];
      }
      return { ...next, ...errors };
    });
    if (Object.keys(errors).length > 0) {
      document.getElementById(Object.keys(errors)[0])?.focus();
      return;
    }

    setSaving("password");
    setFeedback(null);
    try {
      const { error: currentPasswordError } =
        await supabase.auth.signInWithPassword({
        email: user.email,
        password: currentPassword,
      });
      if (currentPasswordError) {
        setFeedback({
          section: "password",
          type: "error",
          message: "Current password is incorrect.",
        });
        setFieldError("current_password", "Current password is incorrect.");
        document.getElementById("current_password")?.focus();
        return;
      }

      const { error } = await supabase.auth.updateUser({ password: newPassword });
      if (error) {
        setFeedback({
          section: "password",
          type: "error",
          message: error.message,
        });
        return;
      }
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setFieldErrors((previous) => {
        const next = { ...previous };
        delete next.current_password;
        delete next.new_password;
        delete next.confirm_password;
        return next;
      });
      setFeedback({
        section: "password",
        type: "success",
        message: "Password updated.",
      });
    } catch {
      setFeedback({
        section: "password",
        type: "error",
        message: "Unable to update your password. Please try again.",
      });
    } finally {
      setSaving(null);
    }
  }

  const initials = profileNameFrom(
    user?.user_metadata?.full_name,
    admin?.full_name || user?.email,
  )
    .split(/\s+/)
    .map((part) => part[0])
    .filter(Boolean)
    .join("")
    .slice(0, 2)
    .toUpperCase();

  const renderAvatar = activeAvatar && !avatarError;

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.3 }}
    >
      <PageHeader
        title="Profile"
        subtitle="Manage your personal account details"
      />

      <div className="flex max-w-4xl flex-col gap-5">
        <section className="border border-[#ECECEC] rounded-lg bg-white p-5">
          <div className="mb-5 flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-full bg-[#f0f2f7]">
              <UserRound size={16} className="text-[#0A1F44]" />
            </div>
            <div>
              <h2 className="font-display text-[16px] font-medium text-[#0A1F44]">
                Personal details
              </h2>
              <p className="font-body text-[12px] text-[#757575]">
                Your display name and profile photo.
              </p>
            </div>
          </div>

          {notice?.section === "profile" && <Feedback notice={notice} />}

          <div className="mb-5 flex items-center gap-4">
            <div className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-full bg-[#0A1F44] font-body text-lg font-medium text-white">
              {renderAvatar ? (
                <img
                  src={activeAvatar}
                  alt="Profile"
                  className="h-full w-full object-cover"
                  onError={() => {
                    setAvatarError(true);
                    if (avatarPreview) {
                      URL.revokeObjectURL(avatarPreview);
                      setAvatarPreview("");
                    }
                  }}
                />
              ) : (
                initials
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <label className="flex min-h-[40px] cursor-pointer items-center justify-center gap-2 rounded-lg border border-[#ECECEC] px-4 py-1.5 font-body text-[12px] font-medium text-[#0A1F44] transition-colors hover:bg-[#f0f2f7]">
                <Camera size={13} />
                Choose photo
                <input
                  id="avatar_file"
                  type="file"
                  accept="image/jpeg,image/png,image/webp,image/avif"
                  className="sr-only"
                  aria-invalid={avatarFieldError ? true : undefined}
                  aria-describedby={avatarFieldError ? "avatar_file-error" : undefined}
                  onChange={(event) =>
                    void chooseAvatar(event.target.files?.[0] ?? null)
                  }
                />
              </label>
              {avatarFile && (
                <button
                  type="button"
                  onClick={() => void uploadAvatar()}
                  disabled={saving === "profile" || removing}
                  className="flex min-h-[40px] items-center justify-center gap-2 rounded-lg border border-[#0A1F44] px-4 py-1.5 font-body text-[12px] font-medium text-[#0A1F44] transition-colors hover:bg-[#f0f2f7] disabled:opacity-50"
                >
                  <Camera size={13} />{" "}
                  {saving === "profile" ? "Uploading…" : "Upload photo"}
                </button>
              )}
              {hasSavedAvatar && (
                <button
                  type="button"
                  onClick={() => void removeAvatar()}
                  disabled={removing || saving === "profile"}
                  className="flex min-h-[40px] items-center justify-center gap-2 rounded-lg border border-[#ECECEC] px-4 py-1.5 font-body text-[12px] font-medium text-red-600 transition-colors hover:bg-red-50 disabled:opacity-50"
                >
                  <Trash2 size={13} />
                  {removing ? "Removing…" : "Remove photo"}
                </button>
              )}
            </div>
          </div>
          {avatarFieldError && (
            <p id="avatar_file-error" className="mb-4 font-body text-[12px] text-red-600" role="alert">
              {avatarFieldError}
            </p>
          )}

          <form
            onSubmit={saveProfile}
            noValidate
            className="flex flex-col gap-4 sm:flex-row sm:items-end"
          >
            <div className="flex-1">
              <ValidatedField
                id="display_name"
                label="Display name"
                error={fieldErrors.display_name}
                className="w-full rounded-lg border border-[#ECECEC] bg-white px-3.5 py-2.5 font-body text-[13px] text-[#0A1F44] outline-none transition-colors focus:border-[#0A1F44]"
                labelClassName="mb-1.5 block font-body text-[12px] font-medium text-[#0A1F44]"
              >
                {(control) => (
                  <input
                    {...control}
                    value={displayName}
                    maxLength={100}
                    autoComplete="name"
                    onBlur={() => setFieldError(
                      "display_name",
                      displayName.trim().length < 2
                        ? "Display name must contain 2 to 100 characters."
                        : null,
                    )}
                    onChange={(event) => {
                      const next = event.target.value;
                      setDisplayName(next);
                      if (fieldErrors.display_name) {
                        setFieldError(
                          "display_name",
                          next.trim().length < 2
                            ? "Display name must contain 2 to 100 characters."
                            : null,
                        );
                      }
                    }}
                    className={control.className}
                  />
                )}
              </ValidatedField>
            </div>
            <SaveButton loading={saving === "profile"}>Save name</SaveButton>
          </form>
        </section>

        <section className="border border-[#ECECEC] rounded-lg bg-white p-5">
          <div className="mb-5 flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-full bg-[#f0f2f7]">
              <Mail size={16} className="text-[#0A1F44]" />
            </div>
            <div>
              <h2 className="font-display text-[16px] font-medium text-[#0A1F44]">
                Email address
              </h2>
              <p className="font-body text-[12px] text-[#757575]">
                Changing your email requires confirmation from Supabase Auth.
              </p>
            </div>
          </div>
          {notice?.section === "email" && <Feedback notice={notice} />}
          <form
            onSubmit={saveEmail}
            noValidate
            className="flex flex-col gap-4 sm:flex-row sm:items-end"
          >
            <div className="flex-1">
              <ValidatedField
                id="email"
                label="Email"
                error={fieldErrors.email}
                className="w-full rounded-lg border border-[#ECECEC] bg-white px-3.5 py-2.5 font-body text-[13px] text-[#0A1F44] outline-none transition-colors focus:border-[#0A1F44]"
                labelClassName="mb-1.5 block font-body text-[12px] font-medium text-[#0A1F44]"
              >
                {(control) => (
                  <input
                    {...control}
                    type="email"
                    autoComplete="email"
                    maxLength={254}
                    value={email}
                    onBlur={() => setFieldError(
                      "email",
                      validateGuestFieldsForDisplay({ email: email.trim().toLowerCase() }).email ?? null,
                    )}
                    onChange={(event) => {
                      const next = event.target.value;
                      setEmail(next);
                      if (fieldErrors.email) {
                        setFieldError(
                          "email",
                          validateGuestFieldsForDisplay({ email: next.trim().toLowerCase() }).email ?? null,
                        );
                      }
                    }}
                    className={control.className}
                  />
                )}
              </ValidatedField>
            </div>
            <SaveButton loading={saving === "email"}>Save email</SaveButton>
          </form>
        </section>

        <section className="border border-[#ECECEC] rounded-lg bg-white p-5">
          <div className="mb-5 flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-full bg-[#f0f2f7]">
              <KeyRound size={16} className="text-[#0A1F44]" />
            </div>
            <div>
              <h2 className="font-display text-[16px] font-medium text-[#0A1F44]">
                Password
              </h2>
              <p className="font-body text-[12px] text-[#757575]">
                Use at least 8 characters, including uppercase, lowercase, and a
                number.
              </p>
            </div>
          </div>
          {notice?.section === "password" && <Feedback notice={notice} />}
          <form
            onSubmit={savePassword}
            noValidate
            className="grid grid-cols-1 gap-4 sm:grid-cols-2"
          >
            <PasswordField
              id="current_password"
              label="Current password"
              value={currentPassword}
              onChange={(value) => {
                setCurrentPassword(value);
                if (notice?.section === "password" && notice.type === "error") setFeedback(null);
                if (fieldErrors.current_password) {
                  setFieldError("current_password", validatePasswordField("current_password", value));
                }
              }}
              error={fieldErrors.current_password}
              onValidate={(value) => setFieldError(
                "current_password",
                validatePasswordField("current_password", value),
              )}
            />
            <PasswordField
              id="new_password"
              label="New password"
              value={newPassword}
              onChange={(value) => {
                setNewPassword(value);
                if (notice?.section === "password" && notice.type === "error") setFeedback(null);
                if (fieldErrors.new_password) {
                  setFieldError("new_password", validatePasswordField("new_password", value));
                }
                if (confirmPassword && fieldErrors.confirm_password) {
                  setFieldError("confirm_password", validatePasswordField("confirm_password", confirmPassword, value));
                }
              }}
              error={fieldErrors.new_password}
              onValidate={(value) => setFieldError(
                "new_password",
                validatePasswordField("new_password", value),
              )}
            />
            <PasswordField
              id="confirm_password"
              label="Confirm new password"
              value={confirmPassword}
              onChange={(value) => {
                setConfirmPassword(value);
                if (notice?.section === "password" && notice.type === "error") setFeedback(null);
                if (fieldErrors.confirm_password) {
                  setFieldError("confirm_password", validatePasswordField("confirm_password", value));
                }
              }}
              error={fieldErrors.confirm_password}
              onValidate={(value) => setFieldError(
                "confirm_password",
                validatePasswordField("confirm_password", value),
              )}
            />
            <div className="flex items-end">
              <SaveButton loading={saving === "password"}>
                Update password
              </SaveButton>
            </div>
          </form>
        </section>
      </div>
    </motion.div>
  );
}

function PasswordField({
  id,
  label,
  value,
  onChange,
  error,
  onValidate,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  error?: string;
  onValidate: (value: string) => void;
}) {
  return (
    <ValidatedField
      id={id}
      label={label}
      error={error}
      className="w-full rounded-lg border border-[#ECECEC] bg-white px-3.5 py-2.5 font-body text-[13px] text-[#0A1F44] outline-none transition-colors focus:border-[#0A1F44]"
      labelClassName="mb-1.5 block font-body text-[12px] font-medium text-[#0A1F44]"
    >
      {(control) => (
        <input
          {...control}
          type="password"
          autoComplete={id === "current_password" ? "current-password" : "new-password"}
          value={value}
          onBlur={() => onValidate(value)}
          onChange={(event) => onChange(event.target.value)}
          className={control.className}
        />
      )}
    </ValidatedField>
  );
}

function Feedback({ notice }: { notice: Exclude<Notice, null> }) {
  return (
    <div
      className={`mb-4 flex items-center gap-2 rounded-lg border px-4 py-3 font-body text-[13px] ${notice.type === "success" ? "border-[#B9D7BF] bg-[#F0F7F1] text-[#2F6B3B]" : "border-red-200 bg-red-50 text-red-700"}`}
    >
      {notice.type === "success" && <Check size={14} />} {notice.message}
    </div>
  );
}
