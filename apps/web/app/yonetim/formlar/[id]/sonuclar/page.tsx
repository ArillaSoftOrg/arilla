import { getFormResults } from "@arilla/core";
import { getDatabase } from "@arilla/db";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireCapability } from "../../../../lib/dal.ts";
import styles from "../../../admin.module.css";
import {
  EmptyPanel,
  Meter,
  Notice,
  PageHeader,
  Panel,
  Stat,
  StatStrip,
  StatusText,
} from "../../../admin-ui.tsx";
import { formatCount, formatDateTime, positiveInt } from "../../../format.ts";

/**
 * Form sonuçları (docs/decisions/0058): özet sayılar, seçenek dağılımı ve
 * metin yanıtları. Kullanıcı referansı hesabın public kimliğidir (e-posta
 * gösterilmez). Görüntüleme `forms.results_view` olarak denetlenir.
 */
export default async function FormResultsPage({ params }: { params: Promise<{ id: string }> }) {
  const { actor } = await requireCapability("forms.manage");
  const id = positiveInt((await params).id);
  if (!id) notFound();
  const results = await getFormResults(getDatabase(), actor, id);
  if (!results) notFound();

  return (
    <div className={styles.page}>
      <PageHeader title={`Sonuçlar: ${results.title}`}>
        <p className={styles.muted}>
          Durum: <StatusText status={results.status} /> ·{" "}
          <Link href={`/yonetim/formlar/${results.formId}`}>Formu düzenle</Link> ·{" "}
          <Link href="/yonetim/formlar">Tüm formlar</Link>
        </p>
      </PageHeader>

      <StatStrip label="Yanıt sayıları" cards>
        <Stat label="Toplam yanıt" value={formatCount(results.totalResponses)} />
        <Stat
          label="Giriş yapmış kullanıcıdan"
          value={formatCount(results.authenticatedResponses)}
        />
        <Stat label="Anonim" value={formatCount(results.anonymousResponses)} />
        {results.kind === "onboarding" || results.skipCount > 0 ? (
          <Stat label="“Şimdilik geç” diyen" value={formatCount(results.skipCount)} />
        ) : null}
      </StatStrip>
      <Notice>
        Yalnızca gönderilen (tamamlanan) yanıtlar kaydedilir; yarım bırakılan formlar sayılmaz.
      </Notice>

      {results.totalResponses === 0 ? (
        <EmptyPanel title="Henüz yanıt yok." description="Yanıtlar geldikçe burada görünür." />
      ) : null}

      {results.questions.map((question, index) => (
        <Panel
          key={question.questionId}
          id={`soru-${question.questionId}`}
          title={`${index + 1}. ${question.label}`}
        >
          <p className={styles.meta}>{formatCount(question.answered)} yanıt</p>
          {"options" in question ? (
            <div className={styles.stack}>
              {question.options.map((option) => (
                <Meter
                  key={option.label}
                  label={option.label}
                  value={option.count}
                  max={question.answered}
                  text={`${formatCount(option.count)} · %${option.percent.toLocaleString("tr-TR")}`}
                />
              ))}
            </div>
          ) : (
            <>
              {question.answers.length === 0 ? (
                <p className={styles.muted}>Yanıt yok.</p>
              ) : (
                <ul className={styles.answerList}>
                  {question.answers.map((answer) => (
                    <li
                      key={`${answer.submittedAt.getTime()}-${answer.userRef ?? ""}-${answer.text}`}
                    >
                      <span className={styles.answerText}>{answer.text}</span>
                      <span className={styles.meta}>
                        {formatDateTime(answer.submittedAt)} ·{" "}
                        {answer.userRef ? `hesap ${answer.userRef.slice(0, 8)}` : "anonim"}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
              {question.truncated ? (
                <p className={styles.muted}>En yeni 200 yanıt gösteriliyor.</p>
              ) : null}
            </>
          )}
        </Panel>
      ))}
    </div>
  );
}
