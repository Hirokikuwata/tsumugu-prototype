import { PrismaClient } from "@prisma/client";
import { PERSONAS } from "../src/lib/personas";
import { LOCAL_USER_ID } from "../src/lib/constants";

const prisma = new PrismaClient();

async function main(): Promise<void> {
  await prisma.user.upsert({
    where: { id: LOCAL_USER_ID },
    update: {},
    create: { id: LOCAL_USER_ID, displayName: "あなた" },
  });

  for (const p of PERSONAS) {
    const data = {
      name: p.name,
      age: p.age,
      role: p.role,
      appearance: p.appearance,
      intro: p.intro,
      personality: JSON.stringify(p.personality),
      interests: JSON.stringify(p.interests),
      speakingStyle: p.speakingStyle,
      relationshipType: p.relationshipType,
      learningGoals: JSON.stringify(p.learningGoals),
      systemPrompt: p.systemPrompt,
      knowledgeDomain: p.knowledgeDomain,
      notebookName: p.notebookName,
      stageLabels: JSON.stringify(p.stageLabels),
      avatarColor: p.avatarColor,
      sortOrder: p.sortOrder,
    };
    await prisma.character.upsert({
      where: { id: p.id },
      update: data,
      create: { id: p.id, ...data },
    });
  }
  console.log(`Seeded local user and ${PERSONAS.length} characters.`);
}

main()
  .catch((e: unknown) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => {
    void prisma.$disconnect();
  });
