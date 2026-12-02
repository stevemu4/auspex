"use client";
import { useCallback, useReducer, type SetStateAction } from "react";
import type { GenerationPhase } from "./types";
type State = {
  status: "idle" | "loading" | "done" | "error";
  generationProgress: number;
  generationPhase: GenerationPhase;
  error: { message: string; hint: string };
};
const initial: State = {
  status: "idle",
  generationProgress: 0,
  generationPhase: "preparing",
  error: { message: "", hint: "" },
};
type Action =
  | { type: "status"; value: SetStateAction<State["status"]> }
  | { type: "generationProgress"; value: SetStateAction<number> }
  | { type: "generationPhase"; value: SetStateAction<GenerationPhase> }
  | { type: "error"; value: SetStateAction<State["error"]> };
export function useGenerationState() {
  const [state, dispatch] = useReducer((previous: State, action: Action): State => {
    switch (action.type) {
      case "status":
        return {
          ...previous,
          status: typeof action.value === "function" ? action.value(previous.status) : action.value,
        };
      case "generationProgress":
        return {
          ...previous,
          generationProgress:
            typeof action.value === "function"
              ? action.value(previous.generationProgress)
              : action.value,
        };
      case "generationPhase":
        return {
          ...previous,
          generationPhase:
            typeof action.value === "function"
              ? action.value(previous.generationPhase)
              : action.value,
        };
      case "error":
        return {
          ...previous,
          error: typeof action.value === "function" ? action.value(previous.error) : action.value,
        };
    }
  }, initial);
  return {
    ...state,
    setStatus: useCallback(
      (value: SetStateAction<State["status"]>) => dispatch({ type: "status", value }),
      [],
    ),
    setGenerationProgress: useCallback(
      (value: SetStateAction<number>) => dispatch({ type: "generationProgress", value }),
      [],
    ),
    setGenerationPhase: useCallback(
      (value: SetStateAction<GenerationPhase>) => dispatch({ type: "generationPhase", value }),
      [],
    ),
    setError: useCallback(
      (value: SetStateAction<State["error"]>) => dispatch({ type: "error", value }),
      [],
    ),
  };
}
