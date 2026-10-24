-- Conversations between two users (always stored with lower id first)
CREATE TABLE IF NOT EXISTS conversations (
  id              SERIAL PRIMARY KEY,
  participant_1_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  participant_2_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at      TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE (participant_1_id, participant_2_id),
  CHECK (participant_1_id < participant_2_id)
);

-- Messages within a conversation
CREATE TABLE IF NOT EXISTS messages (
  id              SERIAL PRIMARY KEY,
  conversation_id INT  NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  sender_id       INT  NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  body            TEXT NOT NULL CHECK (length(body) > 0 AND length(body) <= 4000),
  read_at         TIMESTAMPTZ,
  created_at      TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_messages_conversation ON messages(conversation_id, created_at DESC);
