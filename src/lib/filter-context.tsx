import { createContext, useContext, useState, type ReactNode } from "react";
import type { ContactFilters } from "@/lib/types";

const defaultFilters: ContactFilters = {
  search: "",
  sector: "all",
  temperature: "all",
  prime: "all",
  areaOfInterest: "all",
  followUpOnly: false,
};

interface FilterContextType {
  filters: ContactFilters;
  setFilters: (filters: ContactFilters) => void;
}

const FilterContext = createContext<FilterContextType>({
  filters: defaultFilters,
  setFilters: () => {},
});

export function FilterProvider({ children }: { children: ReactNode }) {
  const [filters, setFilters] = useState<ContactFilters>(defaultFilters);
  return (
    <FilterContext.Provider value={{ filters, setFilters }}>
      {children}
    </FilterContext.Provider>
  );
}

export function useFilters() {
  return useContext(FilterContext);
}
