import { useState } from "react";
import licenses from "../../lib/licenses.json";
import { T } from "../../ui/base";
import { Row, Section } from "../../ui/rows";
import { SettingsPage } from "../../ui/settings";

/** Uygulamanın doğrudan kullandığı açık kaynak paketler; liste `npm run licenses` ile üretilir. */
export default function Licenses() {
  const [open, setOpen] = useState<string | null>(null);
  return (
    <SettingsPage>
      <Section>
        {licenses.map(({ name, version, license, text }) => (
          <Section key={name}>
            <Row
              label={name}
              value={license}
              trailing="none"
              onPress={() => setOpen(open === name ? null : name)}
            />
            {open === name ? (
              <T variant="small" tone="muted" selectable>
                {`${version}\n\n${text || `Lisans: ${license}`}`}
              </T>
            ) : null}
          </Section>
        ))}
      </Section>
    </SettingsPage>
  );
}
