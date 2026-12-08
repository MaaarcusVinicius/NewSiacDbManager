import { create } from "zustand";
import type { AppView } from "@/app/routes";

interface NavigationState {
  activeView: AppView;
  navigateTo: (view: AppView) => void;
}

export const useNavigationStore = create<NavigationState>((set) => ({
  activeView: "overview",
  navigateTo: (view) => set({ activeView: view }),
}));
