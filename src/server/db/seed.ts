import { campaigns, criteria } from "./schema";
import type { Db } from "./client";
import { DEFAULT_SCORE_AXES } from "../../lib/scoring";
import { DEFAULT_CRITERIA } from "../../lib/settings-schema";

type CampaignRow = typeof campaigns.$inferInsert;
type CriterionRow = Omit<typeof criteria.$inferInsert, "campaignId" | "position">;

// Campagnes de Signarama Montpellier, insérées une seule fois au premier démarrage.
// Ce sont les deux postes que l'agence recrute le plus souvent.
const demo: { campaign: CampaignRow; criteria: CriterionRow[] }[] = [
  {
    campaign: {
      id: "assistant-commercial",
      title: "Assistant(e) commercial(e) et administratif(ve)",
      team: "Accueil et administration des ventes",
      location: "Vendargues",
      status: "Ouverte",
      gmailLabel: "Recrutement/Assistant-commercial",
      shortlistSize: 5,
      openedAt: "2026-03-09",
      scoreAxes: DEFAULT_SCORE_AXES,
    },
    criteria: DEFAULT_CRITERIA,
  },
  {
    campaign: {
      id: "technicien-poseur",
      title: "Technicien(ne) de production et poseur d'enseignes",
      team: "Atelier et pose",
      location: "Vendargues",
      status: "Ouverte",
      gmailLabel: "Recrutement/Poseur",
      shortlistSize: 5,
      openedAt: "2026-09-01",
      scoreAxes: [
        {
          id: "experience",
          label: "Expérience",
          description:
            "Expérience en pose d'enseignes, signalétique, menuiserie, électricité ou travaux en hauteur.",
          weight: 50,
        },
        {
          id: "equipe",
          label: "Autonomie et sécurité",
          description:
            "Travail en binôme, autonomie sur chantier, habilitations et respect des règles de sécurité.",
          weight: 30,
        },
        {
          id: "diplomes",
          label: "Diplômes et habilitations",
          description:
            "CAP ou Bac pro du bâtiment ou de l'électricité, CACES nacelle, habilitation électrique, permis B.",
          weight: 20,
        },
      ],
    },
    criteria: [
      { kind: "libre", label: "Permis", value: "Permis B", eliminatory: true },
      {
        kind: "libre",
        label: "Habilitations",
        value: "CACES nacelle (R486), habilitation électrique",
      },
    ],
  },
];

export async function seedDemo(db: Db) {
  for (const { campaign, criteria: list } of demo) {
    await db.insert(campaigns).values(campaign);
    if (list.length > 0) {
      await db
        .insert(criteria)
        .values(list.map((c, i) => ({ ...c, campaignId: campaign.id!, position: i })));
    }
  }
}
