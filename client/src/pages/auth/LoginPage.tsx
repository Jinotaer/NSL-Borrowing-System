import { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  Dna,
  Lock,
  Mail,
  Eye,
  EyeOff,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  X,
} from "lucide-react";
import labIllustration from "../../assets/icon.png";
import logo from "../../assets/logo.png";
import { loginSchema, type LoginInput } from "../../schemas";
import { ForgotPasswordFlow } from "./ForgotPassword";
import { useAuthStore } from "../../stores/authStore";
import { toError } from "../../services/api/client";
import { friendlyError } from "../../constants";

export function LoginPage() {
  const nav = useNavigate();
  const login = useAuthStore((s) => s.login);
  const [serverError, setServerError] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [mode, setMode] = useState<"login" | "forgot">("login");
  const [notice, setNotice] = useState("");
  const [forgotEmail, setForgotEmail] = useState("");

  // Automatically dismiss the error popup after 6 seconds
  useEffect(() => {
    if (!serverError) return;
    const timer = setTimeout(() => {
      setServerError("");
    }, 6000);
    return () => clearTimeout(timer);
  }, [serverError]);

  const {
    register,
    handleSubmit,
    setValue,
    getValues,
    formState: { errors, isSubmitting },
  } = useForm<LoginInput>({
    resolver: zodResolver(loginSchema),
    defaultValues: {
      email: "",
      password: "",
    },
  });

  const onSubmit = handleSubmit(async (values) => {
    setServerError("");
    setNotice("");
    try {
      await login(values.email, values.password);
      nav("/dashboard");
    } catch (e) {
      const n = toError(e);
      setServerError(
        n.code === "LOCAL_API_UNREACHABLE"
          ? n.message
          : friendlyError(n.code, n.message),
      );
    }
  });

  const openForgot = () => {
    setServerError("");
    setNotice("");
    setForgotEmail(getValues("email") ?? "");
    setMode("forgot");
  };

  return (
    <div className="relative min-h-screen w-full bg-white overflow-x-hidden font-sans">
      <div className="flex min-h-screen w-full flex-col lg:flex-row">
        {/* =========================================
            LEFT COLUMN: Pure White Background with Large Solid Green Curved Circle
           ========================================= */}
        <div className="relative flex min-h-[460px] lg:min-h-screen w-full lg:w-1/2 flex-col justify-between overflow-hidden bg-[#F8FAFC] p-6 sm:p-10 lg:p-12">
          {/* Decorative Background Arcs — Left Column */}
          <svg
            className="pointer-events-none absolute inset-0 h-full w-full"
            aria-hidden="true"
          >
            {/* Top-left dashed arc */}
            <circle
              cx="-60"
              cy="-40"
              r="260"
              fill="none"
              stroke="#b2dfdb"
              strokeWidth="1.5"
              strokeDasharray="8 6"
              opacity="0.5"
            />
            <circle
              cx="-60"
              cy="-40"
              r="320"
              fill="none"
              stroke="#b2dfdb"
              strokeWidth="1"
              strokeDasharray="4 8"
              opacity="0.35"
            />
            {/* Bottom-right dotted arc */}
            <circle
              cx="100%"
              cy="100%"
              r="200"
              fill="none"
              stroke="#b2dfdb"
              strokeWidth="1.5"
              strokeDasharray="3 6"
              opacity="0.4"
            />
            <circle
              cx="100%"
              cy="100%"
              r="280"
              fill="none"
              stroke="#80cbc4"
              strokeWidth="1"
              strokeDasharray="6 10"
              opacity="0.25"
            />
            {/* Small accent dots */}
            <circle cx="15%" cy="85%" r="3" fill="#80cbc4" opacity="0.3" />
            <circle cx="80%" cy="12%" r="4" fill="#b2dfdb" opacity="0.35" />
            <circle cx="90%" cy="25%" r="2.5" fill="#80cbc4" opacity="0.25" />
          </svg>

          {/* Center Illustration with Solid Green Organic Curved Backdrop */}
          <div className="relative z-10 my-auto flex items-center justify-center py-6 sm:py-10">
            <div className="relative flex items-center justify-center w-full max-w-[380px] sm:max-w-[420px] lg:max-w-[460px] xl:max-w-[500px]">
              {/* Center Illustration */}
              <img
                src={labIllustration}
                alt="Laboratory Scientist with DNA Helix and Specimens"
                className="relative z-10 mx-auto h-auto w-full object-contain select-none"
                draggable={false}
              />
            </div>
          </div>
        </div>

        {/* =========================================
            RIGHT COLUMN: Clean Login Card (matching 2.png) bg-[#0B192C]
           ========================================= */}
        <div className="relative flex min-h-screen w-full lg:w-1/2 flex-col items-center justify-center overflow-hidden bg-[#F8FAFC] p-6 sm:p-10 lg:p-14 xl:p-20">
          {/* Decorative Background Arcs — Right Column */}
          <svg
            className="pointer-events-none absolute inset-0 h-full w-full"
            aria-hidden="true"
          >
            {/* Top-right dashed arc */}
            <circle
              cx="110%"
              cy="-80"
              r="300"
              fill="none"
              stroke="#b2dfdb"
              strokeWidth="1.5"
              strokeDasharray="8 6"
              opacity="0.45"
            />
            <circle
              cx="110%"
              cy="-80"
              r="380"
              fill="none"
              stroke="#b2dfdb"
              strokeWidth="1"
              strokeDasharray="4 10"
              opacity="0.3"
            />
            {/* Bottom-left dotted arc */}
            <circle
              cx="-40"
              cy="110%"
              r="220"
              fill="none"
              stroke="#80cbc4"
              strokeWidth="1.5"
              strokeDasharray="3 6"
              opacity="0.35"
            />
            <circle
              cx="-40"
              cy="110%"
              r="300"
              fill="none"
              stroke="#b2dfdb"
              strokeWidth="1"
              strokeDasharray="6 8"
              opacity="0.2"
            />
            {/* Small accent dots */}
            <circle cx="20%" cy="15%" r="3" fill="#80cbc4" opacity="0.3" />
            <circle cx="85%" cy="80%" r="4" fill="#b2dfdb" opacity="0.3" />
            <circle cx="10%" cy="70%" r="2.5" fill="#80cbc4" opacity="0.2" />
          </svg>
          {/* Main Form Content Container — Floating Card */}
          <div className="w-full max-w-md mx-auto rounded-2xl border border-slate-200 bg-white p-8 sm:p-10 ">
            {/* Header: Centered Logo */}
            <div className="flex flex-col items-center mb-8">
              <div className="flex h-28 w-28 shrink-0 items-center justify-center">
                <img
                  src={logo}
                  alt="Logo"
                  className="h-28 w-28 object-contain"
                />
              </div>

              {/* Login Heading — login mode only; the reset flow brings its own headings */}
              {mode === "login" && (
                <>
                  <h1 className="text-3xl font-extrabold tracking-tight text-slate-900">
                    Login
                  </h1>
                  <p className="mt-1.5 text-sm text-slate-500 text-center">
                    Sign in with your verified laboratory staff credentials
                  </p>
                </>
              )}
            </div>


            {/* Success Notice */}
            {mode === "login" && notice && (
              <div
                role="status"
                className="mb-5 flex items-start gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-3.5 text-xs text-emerald-800 shadow-sm"
              >
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 mt-0.5" />
                <p className="leading-relaxed">{notice}</p>
              </div>
            )}

            {/* Form */}
            {mode === "login" ? (
              <>
                <form
                  onSubmit={onSubmit}
                  className="space-y-4"
                  aria-label="Staff login"
                >
                  {/* Email Input */}
                  <div>
                    <label
                      htmlFor="email"
                      className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-slate-700"
                    >
                      Email
                    </label>
                    <div className="relative group">
                      <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3.5 text-slate-600 transition-colors group-hover:text-[#3B92A5] group-focus-within:text-[#0F5C6E]">
                        <Mail className="h-4 w-4" />
                      </div>
                      <input
                        id="email"
                        type="email"
                        autoComplete="email"
                        placeholder="Enter your email"
                        {...register("email")}
                        className={`w-full min-h-11 rounded-xl border bg-white pl-10 pr-4 py-2.5 text-sm text-slate-900 placeholder:text-slate-500 transition-colors duration-150 ${
                          errors.email
                            ? "border-rose-400 focus:border-rose-500"
                            : "border-slate-300 hover:border-[#3B92A5] focus:border-[#0F5C6E]"
                        }`}
                      />
                    </div>
                    {errors.email?.message && (
                      <p
                        role="alert"
                        className="mt-1 text-xs font-medium text-rose-600"
                      >
                        {errors.email.message}
                      </p>
                    )}
                  </div>

                  {/* Password Input */}
                  <div>
                    <div className="mb-1.5 flex items-center justify-between">
                      <label
                        htmlFor="password"
                        className="block text-xs font-bold uppercase tracking-wider text-slate-700"
                      >
                        Password
                      </label>
                    </div>
                    <div className="relative group">
                      <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3.5 text-slate-600 transition-colors group-hover:text-[#3B92A5] group-focus-within:text-[#0F5C6E]">
                        <Lock className="h-4 w-4" />
                      </div>
                      <input
                        id="password"
                        type={showPassword ? "text" : "password"}
                        autoComplete="current-password"
                        placeholder="Enter your password"
                        {...register("password")}
                        className={`w-full min-h-11 rounded-xl border bg-white pl-10 pr-10 py-2.5 text-sm text-slate-900 placeholder:text-slate-500 transition-colors duration-150 ${
                          errors.password
                            ? "border-rose-400 focus:border-rose-500"
                            : "border-slate-300 hover:border-[#3B92A5] focus:border-[#0F5C6E]"
                        }`}
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword(!showPassword)}
                        className="absolute inset-y-0 right-0 flex w-11 items-center justify-center text-slate-600 transition hover:text-slate-800"
                        aria-label={
                          showPassword ? "Hide password" : "Show password"
                        }
                      >
                        {showPassword ? (
                          <EyeOff className="h-4 w-4" />
                        ) : (
                          <Eye className="h-4 w-4" />
                        )}
                      </button>
                    </div>
                    <div className="flex justify-end mt-2">
                      <button
                        type="button"
                        onClick={openForgot}
                        className="inline-flex min-h-11 items-center text-xs font-bold text-[#0F5C6E] hover:underline cursor-pointer"
                      >
                        Forgot password?
                      </button>
                    </div>
                    {errors.password?.message && (
                      <p
                        role="alert"
                        className="mt-1 text-xs font-medium text-rose-600"
                      >
                        {errors.password.message}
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
                          <span>Signing in…</span>
                        </>
                      ) : (
                        <>
                          <span>Sign in</span>
                          <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
                        </>
                      )}
                    </button>
                  </div>
                </form>
              </>
            ) : (
              <ForgotPasswordFlow
                initialEmail={forgotEmail}
                onBack={() => {
                  setServerError("");
                  setMode("login");
                }}
                onDone={(email) => {
                  setValue("email", email, { shouldValidate: true });
                  setNotice("Password reset. Sign in with your new password.");
                  setMode("login");
                }}
              />
            )}
          </div>
        </div>
      </div>

      {/* Bottom-right Sign-in Verification Error Pop-up */}
      {serverError && (
        <div
          role="alert"
          aria-live="assertive"
          className="fixed bottom-6 right-6 z-50 flex max-w-sm items-start gap-3 rounded-2xl border border-rose-200 bg-rose-50/95 p-4 text-xs text-rose-900 shadow-xl backdrop-blur-sm transition-all duration-200 animate-in fade-in slide-in-from-bottom-5"
        >
          <AlertTriangle className="h-4 w-4 shrink-0 text-rose-600 mt-0.5" />
          <div className="flex-1 space-y-0.5 pr-2">
            <p className="font-semibold text-rose-900 text-sm">
              Sign-in Verification Error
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
    </div>
  );
}