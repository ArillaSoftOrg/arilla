import { createContext, type ReactNode, useContext, useEffect, useState } from "react";
import { Appearance, useColorScheme } from "react-native";
import { prefs, type ThemeChoice } from "../lib/prefs";
import { dark, light } from "./tokens";

export type Colors = Record<keyof typeof light, string>;

export const fonts = {
  regular: "IBMPlexSans_400Regular",
  medium: "IBMPlexSans_500Medium",
  semibold: "IBMPlexSans_600SemiBold",
  bold: "IBMPlexSans_700Bold",
} as const;

const Context = createContext<{
  colors: Colors;
  isDark: boolean;
  choice: ThemeChoice;
  setChoice: (value: ThemeChoice) => void;
}>({ colors: light, isDark: false, choice: "system", setChoice: () => {} });

export const useTheme = () => useContext(Context);

export function ThemeProvider({ children }: { children: ReactNode }) {
  const system = useColorScheme();
  const [choice, setState] = useState<ThemeChoice>("system");
  useEffect(() => {
    void prefs.theme().then(setState);
  }, []);
  // Klavye ve sistem sayfaları da uygulamadaki tema seçimini izlesin.
  useEffect(() => {
    Appearance.setColorScheme(choice === "system" ? "unspecified" : choice);
  }, [choice]);
  const isDark = choice === "dark" || (choice === "system" && system === "dark");
  const setChoice = (value: ThemeChoice) => {
    setState(value);
    void prefs.setTheme(value);
  };
  return (
    <Context.Provider value={{ colors: isDark ? dark : light, isDark, choice, setChoice }}>
      {children}
    </Context.Provider>
  );
}
