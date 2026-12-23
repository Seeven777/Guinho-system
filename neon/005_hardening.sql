-- Endurecimento pós-auditoria (idempotente).
-- Um convite pendente por e-mail: convites expirados são revogados pela API
-- antes de gerar outro, então o índice parcial não trava o fluxo.
CREATE UNIQUE INDEX IF NOT EXISTS ix_invites_one_pending_per_email
  ON access_invitations (lower(email))
  WHERE accepted_at IS NULL AND revoked_at IS NULL;

-- Convite não pode estar aceito e revogado ao mesmo tempo.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'access_invitations_not_accepted_and_revoked'
  ) THEN
    ALTER TABLE access_invitations
      ADD CONSTRAINT access_invitations_not_accepted_and_revoked
      CHECK (accepted_at IS NULL OR revoked_at IS NULL);
  END IF;
END $$;
