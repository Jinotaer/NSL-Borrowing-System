import { useState, useEffect } from "react";
import { Link, useNavigate } from "react-router-dom";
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
    <>
      {/* Header: Centered Logo */}
      <div className="flex flex-col items-center mb-8">
        <div className="flex h-28 w-28 shrink-0 items-center justify-center">
          <img src={logo} alt="Logo" className="h-28 w-28 object-contain" />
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

          <p className="mt-6 text-center text-xs text-slate-500">
            New to LabTrack?{" "}
            <Link
              to="/register"
              className="font-bold text-[#0F5C6E] hover:underline"
            >
              Create an account
            </Link>
          </p>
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
    </>
  );
}
