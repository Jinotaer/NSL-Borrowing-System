import { useState, useEffect } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  Dna,
  Hash,
  Lock,
  Mail,
  User,
  Briefcase,
  Eye,
  EyeOff,
  AlertTriangle,
  ArrowRight,
  ShieldCheck,
  X,
  CheckCircle2,
} from "lucide-react";
import logo from "../../assets/logo.png";
import { registerSchema, type RegisterInput } from "../../schemas";
import { USER_POSITIONS, type UserPosition } from "../../types";
import { useAuthStore } from "../../stores/authStore";
import { toError } from "../../services/api/client";
import { friendlyError } from "../../constants";
import { qk } from "../../features/queries";

type AccountMode = "register" | "setup";

const COPY: Record<AccountMode, {
  title: string;
  subtitle: string;
  submit: string;
  submitting: string;
  errorTitle: string;
  ariaLabel: string;
}> = {
  register: {
    title: "Create account",
    subtitle: "Register for laboratory staff access",
    submit: "Create account",
    submitting: "Creating account…",
    errorTitle: "Account Creation Error",
    ariaLabel: "Create staff account",
  },
  setup: {
    title: "Set up LabTrack",
    subtitle: "Create the first administrator account for this workstation",
    submit: "Create administrator",
    submitting: "Setting up…",
    errorTitle: "Setup Error",
    ariaLabel: "Create administrator account",
  },
};

const inputClass = (invalid: boolean) =>
  `w-full min-h-11 rounded-xl border bg-white py-2.5 text-sm text-slate-900 placeholder:text-slate-500 transition-colors duration-150 ${
    invalid
      ? "border-rose-400 focus:border-rose-500"
      : "border-slate-300 hover:border-[#3B92A5] focus:border-[#0F5C6E]"
  }`;

const iconClass =
  "pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3.5 text-slate-600 transition-colors group-hover:text-[#3B92A5] group-focus-within:text-[#0F5C6E]";

const errorClass = "mt-1 text-xs font-medium text-rose-600";

// Shared form for public self-registration and the one-time first-run setup.
// Both collect exactly the same fields; only the copy and the store action
// differ. Setup additionally marks the setup-status query as completed so the
// router gate does not bounce the freshly signed-in admin back to /setup.
export function AccountForm({ mode }: { mode: AccountMode }) {
  const isSetup = mode === "setup";
  const copy = COPY[mode];
  const nav = useNavigate();
  const qc = useQueryClient();
  const registerAccount = useAuthStore((s) => s.register);
  const setupAccount = useAuthStore((s) => s.setup);
  const clearSession = useAuthStore((s) => s.clearSession);
  const [serverError, setServerError] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [approvalNotice, setApprovalNotice] = useState(false);

  useEffect(() => {
    if (!serverError) return;
    const timer = setTimeout(() => setServerError(""), 6000);
    return () => clearTimeout(timer);
  }, [serverError]);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<RegisterInput>({
    resolver: zodResolver(registerSchema),
    defaultValues: {
      fullName: "",
      idNumber: "",
      email: "",
      password: "",
      position: "",
      confirmPassword: "",
    },
  });

  const onSubmit = handleSubmit(async (values) => {
    setServerError("");
    const payload = {
      fullName: values.fullName,
      idNumber: values.idNumber,
      email: values.email,
      password: values.password,
      position: (values.position || undefined) as UserPosition | undefined,
    };
    try {
      if (isSetup) {
        await setupAccount(payload);
        qc.setQueryData(qk.setupStatus, { needsSetup: false });
        nav("/dashboard");
      } else {
        await registerAccount(payload);
        clearSession();
        setApprovalNotice(true);
        window.setTimeout(() => nav("/login"), 1800);
      }
    } catch (e) {
      const n = toError(e);
      // The database changed underneath us (another admin completed setup, or
      // a fresh DB now requires it). Refresh the gate so it routes correctly.
      if (n.code === "SETUP_ALREADY_COMPLETED" || n.code === "SETUP_REQUIRED") {
        void qc.invalidateQueries({ queryKey: qk.setupStatus });
      }
      setServerError(
        n.code === "LOCAL_API_UNREACHABLE"
          ? n.message
          : friendlyError(n.code, n.message),
      );
    }
  });

  return (
    <>
      {/* Header: Centered Logo */}
      <div className="flex flex-col items-center mb-8">
        <div className="flex h-28 w-28 shrink-0 items-center justify-center">
          <img src={logo} alt="Logo" className="h-28 w-28 object-contain" />
        </div>
        <h1 className="text-3xl font-extrabold tracking-tight text-slate-900">
          {copy.title}
        </h1>
        <p className="mt-1.5 text-sm text-slate-500 text-center">
          {copy.subtitle}
        </p>
      </div>

      {isSetup && (
        <div
          role="status"
          className="mb-5 flex items-start gap-3 rounded-xl border border-sky-200 bg-sky-50 p-3.5 text-xs text-sky-900 shadow-sm"
        >
          <ShieldCheck className="h-4 w-4 shrink-0 text-sky-700 mt-0.5" aria-hidden />
          <p className="leading-relaxed">
            This one-time screen appears because no accounts exist yet. The
            account you create will be the administrator.
          </p>
        </div>
      )}

      <form
        onSubmit={onSubmit}
        className="space-y-4"
        aria-label={copy.ariaLabel}
      >
        {/* Staff ID */}
        <div>
          <label
            htmlFor="idNumber"
            className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-slate-700"
          >
            Staff ID
          </label>
          <div className="relative group">
            <div className={iconClass}>
              <Hash className="h-4 w-4" />
            </div>
            <input
              id="idNumber"
              type="text"
              autoComplete="off"
              placeholder="e.g. P-654"
              {...register("idNumber")}
              className={`${inputClass(!!errors.idNumber)} pl-10 pr-4 font-mono tnum`}
            />
          </div>
          {errors.idNumber?.message && (
            <p role="alert" className={errorClass}>
              {errors.idNumber.message}
            </p>
          )}
        </div>

        {/* Full Name */}
        <div>
          <label
            htmlFor="fullName"
            className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-slate-700"
          >
            Full name
          </label>
          <div className="relative group">
            <div className={iconClass}>
              <User className="h-4 w-4" />
            </div>
            <input
              id="fullName"
              type="text"
              autoComplete="name"
              placeholder="Enter your full name"
              {...register("fullName")}
              className={`${inputClass(!!errors.fullName)} pl-10 pr-4`}
            />
          </div>
          {errors.fullName?.message && (
            <p role="alert" className={errorClass}>
              {errors.fullName.message}
            </p>
          )}
        </div>

        {/* Position */}
        <div>
          <label
            htmlFor="position"
            className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-slate-700"
          >
            Position
          </label>
          <div className="relative group">
            <div className={iconClass}>
              <Briefcase className="h-4 w-4" />
            </div>
            <select
              id="position"
              {...register("position")}
              className={`${inputClass(!!errors.position)} pl-10 pr-4`}
            >
              <option value="">Select position</option>
              {USER_POSITIONS.map((p) => (
                <option key={p} value={p}>{p}</option>
              ))}
            </select>
          </div>
          {errors.position?.message && (
            <p role="alert" className={errorClass}>
              {errors.position.message}
            </p>
          )}
        </div>

        {/* Email */}
        <div>
          <label
            htmlFor="email"
            className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-slate-700"
          >
            Email
          </label>
          <div className="relative group">
            <div className={iconClass}>
              <Mail className="h-4 w-4" />
            </div>
            <input
              id="email"
              type="email"
              autoComplete="email"
              placeholder="Enter your email"
              {...register("email")}
              className={`${inputClass(!!errors.email)} pl-10 pr-4`}
            />
          </div>
          {errors.email?.message && (
            <p role="alert" className={errorClass}>
              {errors.email.message}
            </p>
          )}
        </div>

        {/* Password */}
        <div>
          <label
            htmlFor="password"
            className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-slate-700"
          >
            Password
          </label>
          <div className="relative group">
            <div className={iconClass}>
              <Lock className="h-4 w-4" />
            </div>
            <input
              id="password"
              type={showPassword ? "text" : "password"}
              autoComplete="new-password"
              placeholder="Minimum 8 characters"
              {...register("password")}
              className={`${inputClass(!!errors.password)} pl-10 pr-10`}
            />
            <button
              type="button"
              onClick={() => setShowPassword(!showPassword)}
              className="absolute inset-y-0 right-0 flex w-11 items-center justify-center text-slate-600 transition hover:text-slate-800"
              aria-label={showPassword ? "Hide password" : "Show password"}
            >
              {showPassword ? (
                <EyeOff className="h-4 w-4" />
              ) : (
                <Eye className="h-4 w-4" />
              )}
            </button>
          </div>
          {errors.password?.message && (
            <p role="alert" className={errorClass}>
              {errors.password.message}
            </p>
          )}
        </div>

        {/* Confirm Password */}
        <div>
          <label
            htmlFor="confirmPassword"
            className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-slate-700"
          >
            Confirm password
          </label>
          <div className="relative group">
            <div className={iconClass}>
              <Lock className="h-4 w-4" />
            </div>
            <input
              id="confirmPassword"
              type={showConfirmPassword ? "text" : "password"}
              autoComplete="new-password"
              placeholder="Repeat your password"
              {...register("confirmPassword")}
              className={`${inputClass(!!errors.confirmPassword)} pl-10 pr-10`}
            />
            <button
              type="button"
              onClick={() => setShowConfirmPassword(!showConfirmPassword)}
              className="absolute inset-y-0 right-0 flex w-11 items-center justify-center text-slate-600 transition hover:text-slate-800"
              aria-label={
                showConfirmPassword
                  ? "Hide confirmation password"
                  : "Show confirmation password"
              }
            >
              {showConfirmPassword ? (
                <EyeOff className="h-4 w-4" />
              ) : (
                <Eye className="h-4 w-4" />
              )}
            </button>
          </div>
          {errors.confirmPassword?.message && (
            <p role="alert" className={errorClass}>
              {errors.confirmPassword.message}
            </p>
          )}
        </div>

        {/* Submit Button */}
        <div className="pt-2">
          <button
            type="submit"
            disabled={isSubmitting}
            className="group relative w-full flex items-center justify-center gap-2 rounded-xl bg-[#0F5C6E] px-5 py-3 text-sm font-bold text-white transition-all duration-150 hover:bg-[#105967] active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-60 cursor-pointer"
          >
            {isSubmitting ? (
              <>
                <Dna className="h-4 w-4 animate-spin text-white" />
                <span>{copy.submitting}</span>
              </>
            ) : (
              <>
                <span>{copy.submit}</span>
                <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
              </>
            )}
          </button>
        </div>
      </form>

      {isSetup ? (
        <p className="mt-6 text-center text-xs text-slate-500">
          This screen is only shown once. Keep these credentials safe.
        </p>
      ) : (
        <p className="mt-6 text-center text-xs text-slate-500">
          Already have an account?{" "}
          <Link
            to="/login"
            className="font-bold text-[#0F5C6E] hover:underline"
          >
            Sign in
          </Link>
        </p>
      )}

      {/* Bottom-right error pop-up */}
      {serverError && (
        <div
          role="alert"
          aria-live="assertive"
          className="fixed bottom-6 right-6 z-50 flex max-w-sm items-start gap-3 rounded-2xl border border-rose-200 bg-rose-50/95 p-4 text-xs text-rose-900 shadow-xl backdrop-blur-sm transition-all duration-200 animate-in fade-in slide-in-from-bottom-5"
        >
          <AlertTriangle className="h-4 w-4 shrink-0 text-rose-600 mt-0.5" />
          <div className="flex-1 space-y-0.5 pr-2">
            <p className="font-semibold text-rose-900 text-sm">
              {copy.errorTitle}
            </p>
            <p className="leading-relaxed text-rose-700">{serverError}</p>
          </div>
          <button
            type="button"
            onClick={() => setServerError("")}
            className="rounded-lg p-1 text-rose-400 hover:bg-rose-100 hover:text-rose-700 transition-colors -mr-1 -mt-1"
            aria-label="Dismiss error"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}
      {approvalNotice && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-6 right-6 z-50 flex max-w-sm items-start gap-3 rounded-2xl border border-emerald-200 bg-emerald-50/95 p-4 text-xs text-emerald-900 shadow-xl backdrop-blur-sm transition-all duration-200 animate-in fade-in slide-in-from-bottom-5"
        >
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
          <div className="flex-1 space-y-0.5 pr-2">
            <p className="text-sm font-semibold text-emerald-900">
              Account submitted
            </p>
            <p className="leading-relaxed text-emerald-700">
              An administrator must approve your account before you can sign in.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setApprovalNotice(false)}
            className="-mr-1 -mt-1 rounded-lg p-1 text-emerald-500 transition-colors hover:bg-emerald-100 hover:text-emerald-700"
            aria-label="Dismiss account submitted notice"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}
    </>
  );
}
