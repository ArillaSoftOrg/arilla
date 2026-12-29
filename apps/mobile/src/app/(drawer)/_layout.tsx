import { Drawer } from "expo-router/drawer";
import { DrawerContent } from "../../ui/drawer-content";
import { HeaderActions, MenuButton } from "../../ui/header";
import { fonts, useTheme } from "../../ui/theme";

const SCREENS = [
  ["index", "ManiCepte"],
  ["trends", "Trendler"],
  ["discover", "Keşfet"],
  ["chat/[id]", "ManiCepte"],
] as const;

export default function DrawerLayout() {
  const { colors } = useTheme();
  return (
    <Drawer
      drawerContent={(props) => <DrawerContent {...props} />}
      screenOptions={{
        headerRight: () => <HeaderActions />,
        headerLeft: () => <MenuButton />,
        headerTitleStyle: { fontFamily: fonts.semibold },
        headerShadowVisible: false,
        drawerStyle: { backgroundColor: colors.paper, width: "100%" },
      }}
    >
      {SCREENS.map(([name, title]) => (
        <Drawer.Screen key={name} name={name} options={{ title }} />
      ))}
    </Drawer>
  );
}
