import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { ArrowLeft, Lock, Mail, AlertTriangle } from "lucide-react";
import {
  forgotPasswordSchema,
  verifyCodeSchema,
  newPasswordSchema,
  type ForgotPasswordInput,
  type VerifyCodeInput,
  type NewPasswordInput,
} from "../../schemas";
import { authApi } from "../../services/api/endpoints";
import { toError } from "../../services/api/client";
import { friendlyError } from "../../constants";

interface ForgotPasswordFlowProps {
  initialEmail?: string;
  onBack: () => void;
  onDone: (email: string) => void;
}

// Three distinct steps: 1) send the code to email, 2) confirm the code,
// 3) input the new password. The server re-verifies the code on reset,
// so the confirmed code is carried between steps 2 and 3.
export function ForgotPasswordFlow({ initialEmail = "", onBack, onDone }: ForgotPasswordFlowProps) {
  const [step, setStep] = useState<"forgot" | "code" | "password">("forgot");
  const [serverError, setServerError] = useState("");
  const [notice, setNotice] = useState("");
  const [accountEmail, setAccountEmail] = useState(initialEmail);
  const [confirmedCode, setConfirmedCode] = useState("");

  const forgotForm = useForm<ForgotPasswordInput>({
    resolver: zodResolver(forgotPasswordSchema),
    defaultValues: { email: initialEmail },
  });
  const codeForm = useForm<VerifyCodeInput>({
    resolver: zodResolver(verifyCodeSchema),
    defaultValues: { email: initialEmail, code: "" },
  });
  const passwordForm = useForm<NewPasswordInput>({
    resolver: zodResolver(newPasswordSchema),
    defaultValues: { password: "", confirmPassword: "" },
  });

  const onForgotSubmit = forgotForm.handleSubmit(async (values) => {
    setServerError("");
    try {
      await authApi.forgotPassword(values.email);
      setAccountEmail(values.email);
      codeForm.reset({ email: values.email, code: "" });
      setNotice(
        `We sent a 6-digit code to ${values.email}. It expires in 15 minutes.`,
      );
      setStep("code");
    } catch (e) {
      const n = toError(e);
      setServerError(friendlyError(n.code, n.message));
    }
  });

  const onCodeSubmit = codeForm.handleSubmit(async (values) => {
    setServerError("");
    try {
      await authApi.verifyResetCode(values.email, values.code);
      setAccountEmail(values.email);
      setConfirmedCode(values.code);
      passwordForm.reset({ password: "", confirmPassword: "" });
      setNotice("Code confirmed. Choose a new password below.");
      setStep("password");
    } catch (e) {
      const n = toError(e);
      setServerError(friendlyError(n.code, n.message));
    }
  });

  const onPasswordSubmit = passwordForm.handleSubmit(async (values) => {
    setServerError("");
    try {
      await authApi.resetPassword(accountEmail, confirmedCode, values.password);
      onDone(accountEmail);
    } catch (e) {
      const n = toError(e);
      setServerError(friendlyError(n.code, n.message));
    }
  });

  const resendCode = async () => {
    setServerError("");
    try {
      await authApi.forgotPassword(codeForm.getValues("email"));
      setNotice("A new code is on its way. It expires in 15 minutes.");
    } catch (e) {
      const n = toError(e);
      setServerError(friendlyError(n.code, n.message));
    }
  };

  return (
    <div>
      {serverError && (
        <div
          role="alert"
          className="mb-5 flex items-start gap-3 rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-xs text-rose-800 shadow-sm"
        >
          <AlertTriangle className="h-4 w-4 shrink-0 text-rose-600 mt-0.5" />
          <div className="space-y-0.5">
            <p className="font-semibold text-rose-900">
              Reset Verification Error
            </p>
            <p className="leading-relaxed text-rose-700">{serverError}</p>
          </div>
        </div>
      )}

      {step === "forgot" ? (
        <div aria-label="Forgot password">
          <div className="flex flex-col items-center mb-8">
            <h1 className="text-2xl font-extrabold tracking-tight text-slate-900">
              Reset password
            </h1>
            <p className="mt-1.5 text-sm text-slate-500 text-center">
              Enter your account email and we will send a 6-digit code.
            </p>
          </div>

          <form
            onSubmit={onForgotSubmit}
            className="space-y-4"
            aria-label="Request reset code"
          >
            <div>
              <label
                htmlFor="forgot-email"
                className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-slate-700"
              >
                Email
              </label>
              <div className="relative group">
                <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3.5 text-slate-400 transition-colors group-hover:text-[#3B92A5] group-focus-within:text-[#0F5C6E]">
                  <Mail className="h-4 w-4" />
                </div>
                <input
                  id="forgot-email"
                  type="email"
                  autoComplete="email"
                  placeholder="Enter your email"
                  {...forgotForm.register("email")}
                  className={`w-full rounded-xl border bg-white pl-10 pr-4 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 transition-colors duration-150 focus:outline-none ${
                    forgotForm.formState.errors.email
                      ? "border-rose-400 focus:border-rose-500"
                      : "border-slate-300 hover:border-[#3B92A5] focus:border-[#0F5C6E]"
                  }`}
                />
              </div>
              {forgotForm.formState.errors.email?.message && (
                <p
                  role="alert"
                  className="mt-1 text-xs font-medium text-rose-600"
                >
                  {forgotForm.formState.errors.email.message}
                </p>
              )}
            </div>

            <div className="pt-2">
              <button
                type="submit"
                disabled={forgotForm.formState.isSubmitting}
                className="w-full flex items-center justify-center gap-2 rounded-xl bg-[#0F5C6E] px-5 py-3 text-sm font-bold text-white transition-all duration-150 hover:bg-[#105967] active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-60 cursor-pointer"
              >
                {forgotForm.formState.isSubmitting
                  ? "Sending…"
                  : "Send reset code"}
              </button>
            </div>
          </form>

          <div className="mt-6 text-center">
            <button
              type="button"
              onClick={onBack}
              className="inline-flex items-center gap-1.5 text-xs font-bold text-[#0F5C6E] hover:underline cursor-pointer"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back to login
            </button>
          </div>
        </div>
      ) : step === "code" ? (
        <div aria-label="Confirm reset code">
          <div className="flex flex-col items-center mb-6">
            <h1 className="text-2xl font-extrabold tracking-tight text-slate-900">
              Check your email
            </h1>
            <p className="mt-1.5 text-sm text-slate-500 text-center">
              Enter the 6-digit code we sent{accountEmail ? ` to ${accountEmail}` : ""}.
            </p>
          </div>

          {notice && (
            <div
              role="status"
              className="mb-5 flex items-start gap-3 rounded-xl border border-sky-200 bg-sky-50 p-3.5 text-xs text-sky-800 shadow-sm"
            >
              <Mail className="h-4 w-4 shrink-0 text-sky-600 mt-0.5" />
              <p className="leading-relaxed">{notice}</p>
            </div>
          )}

          <form
            onSubmit={onCodeSubmit}
            className="space-y-4"
            aria-label="Confirm reset code"
          >
            <div>
              <label
                htmlFor="reset-code"
                className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-slate-700"
              >
                6-digit code
              </label>
              <input
                id="reset-code"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                placeholder="123456"
                {...codeForm.register("code")}
                className={`w-full rounded-xl border bg-white px-4 py-2.5 text-center font-mono text-lg tracking-[0.5em] text-slate-900 placeholder:text-slate-300 transition-colors duration-150 focus:outline-none tnum ${
                  codeForm.formState.errors.code
                    ? "border-rose-400 focus:border-rose-500"
                    : "border-slate-300 hover:border-[#3B92A5] focus:border-[#0F5C6E]"
                }`}
              />
              {codeForm.formState.errors.code?.message && (
                <p
                  role="alert"
                  className="mt-1 text-xs font-medium text-rose-600"
                >
                  {codeForm.formState.errors.code.message}
                </p>
              )}
            </div>

            <div className="pt-2">
              <button
                type="submit"
                disabled={codeForm.formState.isSubmitting}
                className="w-full flex items-center justify-center gap-2 rounded-xl bg-[#0F5C6E] px-5 py-3 text-sm font-bold text-white transition-all duration-150 hover:bg-[#105967] active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-60 cursor-pointer"
              >
                {codeForm.formState.isSubmitting
                  ? "Confirming…"
                  : "Confirm code"}
              </button>
            </div>
          </form>

          <div className="mt-6 flex items-center justify-between text-xs">
            <button
              type="button"
              onClick={onBack}
              className="inline-flex items-center gap-1.5 font-bold text-[#0F5C6E] hover:underline cursor-pointer"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back to login
            </button>
            <button
              type="button"
              onClick={resendCode}
              className="font-bold text-[#0F5C6E] hover:underline cursor-pointer"
            >
              Resend code
            </button>
          </div>
        </div>
      ) : (
        <div aria-label="Set new password">
          <div className="flex flex-col items-center mb-6">
            <h1 className="text-2xl font-extrabold tracking-tight text-slate-900">
              Choose a new password
            </h1>
            <p className="mt-1.5 text-sm text-slate-500 text-center">
              Code confirmed{accountEmail ? ` for ${accountEmail}` : ""}. Enter your new password below.
            </p>
          </div>

          {notice && (
            <div
              role="status"
              className="mb-5 flex items-start gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-3.5 text-xs text-emerald-800 shadow-sm"
            >
              <Mail className="h-4 w-4 shrink-0 text-emerald-600 mt-0.5" />
              <p className="leading-relaxed">{notice}</p>
            </div>
          )}

          <form
            onSubmit={onPasswordSubmit}
            className="space-y-4"
            aria-label="Set new password"
          >
            <div>
              <label
                htmlFor="reset-password"
                className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-slate-700"
              >
                New password
              </label>
              <div className="relative group">
                <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3.5 text-slate-400 transition-colors group-hover:text-[#3B92A5] group-focus-within:text-[#0F5C6E]">
                  <Lock className="h-4 w-4" />
                </div>
                <input
                  id="reset-password"
                  type="password"
                  autoComplete="new-password"
                  placeholder="Minimum 8 characters"
                  {...passwordForm.register("password")}
                  className={`w-full rounded-xl border bg-white pl-10 pr-4 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 transition-colors duration-150 focus:outline-none ${
                    passwordForm.formState.errors.password
                      ? "border-rose-400 focus:border-rose-500"
                      : "border-slate-300 hover:border-[#3B92A5] focus:border-[#0F5C6E]"
                  }`}
                />
              </div>
              {passwordForm.formState.errors.password?.message && (
                <p
                  role="alert"
                  className="mt-1 text-xs font-medium text-rose-600"
                >
                  {passwordForm.formState.errors.password.message}
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor="reset-confirm"
                className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-slate-700"
              >
                Confirm password
              </label>
              <div className="relative group">
                <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3.5 text-slate-400 transition-colors group-hover:text-[#3B92A5] group-focus-within:text-[#0F5C6E]">
                  <Lock className="h-4 w-4" />
                </div>
                <input
                  id="reset-confirm"
                  type="password"
                  autoComplete="new-password"
                  placeholder="Repeat the new password"
                  {...passwordForm.register("confirmPassword")}
                  className={`w-full rounded-xl border bg-white pl-10 pr-4 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 transition-colors duration-150 focus:outline-none ${
                    passwordForm.formState.errors.confirmPassword
                      ? "border-rose-400 focus:border-rose-500"
                      : "border-slate-300 hover:border-[#3B92A5] focus:border-[#0F5C6E]"
                  }`}
                />
              </div>
              {passwordForm.formState.errors.confirmPassword?.message && (
                <p
                  role="alert"
                  className="mt-1 text-xs font-medium text-rose-600"
                >
                  {passwordForm.formState.errors.confirmPassword.message}
                </p>
              )}
            </div>

            <div className="pt-2">
              <button
                type="submit"
                disabled={passwordForm.formState.isSubmitting}
                className="w-full flex items-center justify-center gap-2 rounded-xl bg-[#0F5C6E] px-5 py-3 text-sm font-bold text-white transition-all duration-150 hover:bg-[#105967] active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-60 cursor-pointer"
              >
                {passwordForm.formState.isSubmitting
                  ? "Resetting…"
                  : "Reset password"}
              </button>
            </div>
          </form>

          <div className="mt-6 text-center">
            <button
              type="button"
              onClick={onBack}
              className="inline-flex items-center gap-1.5 text-xs font-bold text-[#0F5C6E] hover:underline cursor-pointer"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back to login
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
