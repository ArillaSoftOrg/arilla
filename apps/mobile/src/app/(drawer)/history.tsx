import type { MobileChatSummary } from "@contract";
import { router } from "expo-router";
import { useState } from "react";
import { Pressable, TextInput, View } from "react-native";
import { useAuth } from "../../lib/auth";
import { useLoad } from "../../lib/useLoad";
import { Button, Notice, T } from "../../ui/base";
import { Loaded } from "../../ui/list";
import { fonts, useTheme } from "../../ui/theme";

export default function History() {
  const { signedIn } = useAuth();
  const { colors } = useTheme();
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const state = useLoad<{ page: number; pageCount: number; items: MobileChatSummary[] }>(
    signedIn ? `chats?page=${page}&q=${encodeURIComponent(query)}` : null,
  );
  if (!signedIn) {
    return (
      <Notice
        title="Sohbetlerin hesabında"
        description="Geçmişi görmek için giriş yap."
        action="Giriş yap"
        onAction={() => router.push("/login")}
      />
    );
  }
  return (
    <View style={{ flex: 1 }}>
      <TextInput
        accessibilityLabel="Sohbetlerde ara"
        placeholder="Sohbetlerde ara"
        placeholderTextColor={colors.inkMuted}
        value={query}
        onChangeText={(value) => {
          setQuery(value);
          setPage(1);
        }}
        style={{
          margin: 16,
          marginBottom: 0,
          minHeight: 44,
          borderWidth: 1,
          borderRadius: 12,
          paddingHorizontal: 12,
          borderColor: colors.lineStrong,
          color: colors.ink,
          fontFamily: fonts.regular,
        }}
      />
      <Loaded
        state={state}
        empty={(data) =>
          data.items.length === 0
            ? {
                title: query ? "Sonuç bulunamadı" : "Henüz sohbet yok",
                description: query ? "Başka bir kelime dene." : "İlk sorunu yeni sohbetten sor.",
              }
            : null
        }
      >
        {(data) => (
          <>
            {data.items.map((item) => (
              <Pressable
                key={item.id}
                accessibilityRole="button"
                onPress={() => router.push({ pathname: "/chat/[id]", params: { id: item.id } })}
                style={{
                  minHeight: 48,
                  borderBottomWidth: 1,
                  borderColor: colors.line,
                  paddingBottom: 10,
                }}
              >
                <T variant="strong" numberOfLines={2}>
                  {item.title}
                </T>
                <T variant="small" tone="muted">
                  {new Date(item.lastMessageAt).toLocaleDateString("tr-TR")}
                </T>
              </Pressable>
            ))}
            {data.page > 1 ? (
              <Button
                label="Önceki sayfa"
                kind="secondary"
                onPress={() => setPage(data.page - 1)}
              />
            ) : null}
            {data.page < data.pageCount ? (
              <Button
                label="Sonraki sayfa"
                kind="secondary"
                onPress={() => setPage(data.page + 1)}
              />
            ) : null}
          </>
        )}
      </Loaded>
    </View>
  );
}
