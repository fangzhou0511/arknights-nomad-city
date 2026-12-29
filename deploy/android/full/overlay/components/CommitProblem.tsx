import { createContext, useContext } from "react";

/** Why the last confirmation was refused, while the same choice is still open. */
export const CommitProblemText = createContext("");

/** Stands beside the confirm button it is about. */
export function CommitProblem() {
  const text = useContext(CommitProblemText);
  return text ? (
    <p className="commit-problem" role="alert">
      没有成功：{text}
    </p>
  ) : null;
}
