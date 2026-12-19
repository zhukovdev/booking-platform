"use client";

import {
  ReactNode,
  createContext,
  useContext,
  useEffect,
  useState,
} from "react";
import { HallId } from "@/data/halls";
import { reachGoal } from "@/lib/analytics";

interface HallSelectionContextValue {
  selectedHallId: HallId;
  selectHall: (hallId: HallId) => void;
}

const VALID_HALL_IDS: HallId[] = ["alpha", "beta", "maly"];

const HallSelectionContext = createContext<HallSelectionContextValue>({
  selectedHallId: "alpha",
  selectHall: () => {},
});

export function HallSelectionProvider({ children }: { children: ReactNode }) {
  const [selectedHallId, setSelectedHallId] = useState<HallId>("alpha");

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const hallParam = params.get("hall") as HallId | null;
    if (hallParam && VALID_HALL_IDS.includes(hallParam)) {
      setSelectedHallId(hallParam);
    }
  }, []);

  const selectHall = (hallId: HallId) => {
    setSelectedHallId(hallId);
    reachGoal("hall_select", { hallId });
  };

  return (
    <HallSelectionContext.Provider value={{ selectedHallId, selectHall }}>
      {children}
    </HallSelectionContext.Provider>
  );
}

export function useHallSelection(): HallSelectionContextValue {
  return useContext(HallSelectionContext);
}
