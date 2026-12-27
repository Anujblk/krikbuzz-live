import { useState } from 'react';
import { sendChatMessage } from '../services/matchApi.js';

export default function FanChat({
  matchId,
  token,
  user,
  chatMessages,
  setChatMessages,
}) {
  const [chatText, setChatText] = useState('');
  const [chatError, setChatError] = useState('');
  const [chatLoading, setChatLoading] = useState(false);

  async function handleSendChat(event) {
    event.preventDefault();

    setChatError('');

    if (!token || !user) {
      setChatError('Please log in to participate in chat.');
      return;
    }

    const text = chatText.trim();

    if (!text) return;

    setChatLoading(true);

    try {
      const savedMessage = await sendChatMessage(
        matchId,
        token,
        text
      );

      setChatMessages((previous) => {
        if (previous.some((item) => item.id === savedMessage.id)) {
          return previous;
        }

        return [...previous, savedMessage].slice(-100);
      });

      setChatText('');
    } catch (err) {
      setChatError(err.message || 'Unable to send chat message');
    } finally {
      setChatLoading(false);
    }
  }

  return (
    <section className="feed-card">
      <h2>Fan Chat</h2>
      <p>Discuss the match with other fans in real time.</p>

      <div
        className="chat-messages"
        role="log"
        aria-label="Match chat messages"
        aria-live="polite"
        aria-relevant="additions"
      >
        {chatMessages.length === 0 && (
          <p>No messages yet. Start the conversation!</p>
        )}

        {chatMessages.map((message) => (
          <article className="chat-message" key={message.id}>
            <strong>{message.user_name || 'Fan'}</strong>
            <p>{message.text}</p>

            <small>
              {message.created_at
                ? new Date(message.created_at).toLocaleTimeString()
                : ''}
            </small>
          </article>
        ))}
      </div>

      {!user && <p>Please log in to send messages.</p>}

      <form onSubmit={handleSendChat}>
        <label className="visually-hidden" htmlFor="chat-message">
          Write a chat message
        </label>
        <textarea
          id="chat-message"
          value={chatText}
          onChange={(event) => setChatText(event.target.value)}
          placeholder="Write your message..."
          maxLength={500}
          rows={3}
          disabled={!user || chatLoading}
        />

        <small>{chatText.length}/500 characters</small>

        <button
          type="submit"
          disabled={!user || chatLoading || !chatText.trim()}
        >
          {chatLoading ? 'Sending...' : 'Send Message'}
        </button>
      </form>

      {chatError && <p className="error" role="alert">{chatError}</p>}
    </section>
  );
}
