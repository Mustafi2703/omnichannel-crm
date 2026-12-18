-- Fixed event categories: incoming_call | outgoing_call | info | other
ALTER TABLE "CalendarEvent" ADD COLUMN "category" TEXT NOT NULL DEFAULT 'other';

-- Agents now only see leads they own. Leads created after their chat was assigned have no owner yet,
-- so give them the agent their contact already belongs to.
UPDATE "Lead" AS l
SET "ownerUserId" = c."ownerUserId"
FROM "Contact" AS c
WHERE l."contactId" = c."id" AND l."ownerUserId" IS NULL AND c."ownerUserId" IS NOT NULL;
