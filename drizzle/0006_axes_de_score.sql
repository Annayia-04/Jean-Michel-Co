ALTER TABLE "campaigns" ADD COLUMN "score_axes" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
-- Les 3 axes d'origine reprennent les pondérations de chaque campagne (identifiants inchangés :
-- les notes des analyses existantes restent lisibles).
UPDATE "campaigns" SET "score_axes" = jsonb_build_array(
  jsonb_build_object('id', 'experience', 'label', 'Expérience', 'description', 'Durée et pertinence de l''expérience au regard du poste et du contexte de l''organisation.', 'weight', "weight_experience"),
  jsonb_build_object('id', 'equipe', 'label', 'Travail en équipe', 'description', 'Éléments concrets de travail en équipe : binôme, réunions, projets collectifs, tutorat, transmissions.', 'weight', "weight_equipe"),
  jsonb_build_object('id', 'diplomes', 'label', 'Diplômes', 'description', 'Adéquation des diplômes aux exigences du poste et aux critères fournis (par exemple le CAP AEPE quand il est exigé).', 'weight', "weight_diplomes")
);
