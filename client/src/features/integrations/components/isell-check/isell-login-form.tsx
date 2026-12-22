import { useState } from "react";
import { loginFormProblem, useSaveIsellCredentials } from "@/features/isell-check";
import { Input } from "@/components/ui/input";
import { requestErrorMessage } from "@/lib/request-error";
import { BTN_NAVY_SMALL, BTN_OUTLINE_SMALL } from "../page-classes";

const FIELD = "h-10 rounded-[10px] border-[#CBD5E1] text-[13px]";

/**
 * Username and password for iSell. Write-only: the password is sent once and the field is emptied straight after, and
 * nothing the server sends back ever fills these fields (not even the username).
 */
export function IsellLoginForm({ submitLabel, onSaved, onCancel }: { submitLabel: string; onSaved: () => void; onCancel?: () => void }) {
  const save = useSaveIsellCredentials();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);

  const submit = () => {
    const problem = loginFormProblem(username, password);
    if (problem) return setError(problem);
    if (save.isPending) return;
    setError(null);
    save.mutate(
      { username: username.trim(), password },
      {
        onSuccess: () => {
          setUsername("");
          setPassword("");
          onSaved();
        },
        onError: (err) => setError(requestErrorMessage(err, "Couldn't save the iSell login.")),
      },
    );
  };

  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
      data-testid="isell-login-form"
    >
      <div className="flex flex-wrap gap-3">
        <label className="flex min-w-[200px] flex-1 flex-col gap-1 text-[12px] font-semibold text-[#1F2937]">
          iSell username
          <Input
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            autoComplete="off"
            autoCapitalize="off"
            spellCheck={false}
            maxLength={200}
            className={FIELD}
            data-testid="input-isell-username"
          />
        </label>
        <label className="flex min-w-[200px] flex-1 flex-col gap-1 text-[12px] font-semibold text-[#1F2937]">
          iSell password
          <Input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="new-password"
            maxLength={50}
            className={FIELD}
            data-testid="input-isell-password"
          />
        </label>
      </div>
      {error ? (
        <p className="m-0 text-[13px] text-[#B91C1C]" role="alert" data-testid="isell-login-form-error">
          {error}
        </p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <button type="submit" className={BTN_NAVY_SMALL} disabled={save.isPending} data-testid="button-isell-login-save">
          {save.isPending ? "Saving…" : submitLabel}
        </button>
        {onCancel ? (
          <button type="button" className={BTN_OUTLINE_SMALL} onClick={onCancel} disabled={save.isPending} data-testid="button-isell-login-cancel">
            Cancel
          </button>
        ) : null}
      </div>
    </form>
  );
}
