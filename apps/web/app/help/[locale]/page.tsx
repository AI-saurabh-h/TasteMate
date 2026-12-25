import { notFound } from "next/navigation";
import styles from "../../admin/admin.module.css";

const help = {
  mr: {
    title: "मेनू वापरण्यासाठी मदत",
    steps: [
      "फोनच्या कॅमेऱ्याने टेबलवरील QR कोड स्कॅन करा. मेनूमध्ये मराठी निवडा.",
      "पदार्थ, किंमती आणि सध्याची उपलब्धता पाहा. मेनू चॅट उपलब्ध असल्यास प्रश्न लिहून विचारा.",
      "आवडलेले पदार्थ यादीत जतन करा. ऑर्डर देण्यासाठी ती यादी कर्मचाऱ्यांना दाखवा.",
      "ॲलर्जी किंवा अन्नसुरक्षेबाबत कर्मचाऱ्यांकडून थेट खात्री करून घ्या.",
    ],
    other: "हिन्दी सहायता",
  },
  hi: {
    title: "मेनू इस्तेमाल करने में सहायता",
    steps: [
      "फ़ोन के कैमरे से मेज़ का QR कोड स्कैन करें। मेनू में हिन्दी चुनें।",
      "व्यंजन, कीमतें और उपलब्धता देखें। मेनू चैट उपलब्ध हो तो अपना सवाल लिखें।",
      "पसंद के व्यंजन सूची में सहेजें। ऑर्डर देने के लिए यह सूची कर्मचारियों को दिखाएँ।",
      "एलर्जी और खाद्य सुरक्षा के बारे में कर्मचारियों से सीधे पुष्टि करें।",
    ],
    other: "मराठी मदत",
  },
};

export function generateStaticParams() {
  return [{ locale: "mr" }, { locale: "hi" }];
}

export default async function HelpPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  if (locale !== "mr" && locale !== "hi") notFound();
  const copy = help[locale];
  const other = locale === "mr" ? "hi" : "mr";
  return (
    <main className={styles.shell} lang={locale}>
      <section className={styles.panel}>
        <h1>{copy.title}</h1>
        <ol>
          {copy.steps.map((step) => (
            <li key={step}>{step}</li>
          ))}
        </ol>
        <a href={`/help/${other}`} lang={other}>
          {copy.other}
        </a>
      </section>
    </main>
  );
}
