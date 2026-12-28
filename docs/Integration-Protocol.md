# Integration Protocol - Piano Tap Free4Talk App

This document explains how External Apps communicate with Free4Talk using postMessage, handle participants, and render participant profiles.

## 1. Initialize Free4Talk

```javascript
// In your app's initialization code
const free4Talk = window.Free4Talk();

// After setting up event listeners:
free4Talk.sendReady();
```

## 2. Receive Initial Information

Free4Talk sends initial data in this order:

1. **`ME`** - Current participant `{ id, role }`
2. **`PARTICIPANT_LIST`** - Array of `{ id, role }`
3. **`DISPLAY_MODE`** - `'NORMAL'` or `'MINIMIZED'`
4. **`READY`** - Initialization complete

## 3. Handle Events

The following CustomEvents are dispatched on `window`:

| Event                        | Detail                                    | Description                      |
| ---------------------------- | ----------------------------------------- | -------------------------------- |
| `free4talk:me`               | `{ from, data: { id, role } }`            | Current participant info         |
| `free4talk:participant-list` | `{ from, data: [{ id, role }] }`          | Updated participant list         |
| `free4talk:display-mode`     | `{ from, data: 'NORMAL' \| 'MINIMIZED' }` | Display mode change              |
| `free4talk:ready`            | `{ from, data }`                          | Initialization complete          |
| `free4talk:message`          | `{ from, data: string }`                  | Message from another participant |

### Example Event Handlers

```javascript
// Current participant info
window.addEventListener("free4talk:me", (event) => {
  const { from, data: me } = event.detail;
  console.info("FROM", from, "me", me);
  // Update UI with participant ID and role
});

// Updated participant list
window.addEventListener("free4talk:participant-list", (event) => {
  const { from, data: participantList } = event.detail;
  console.info("FROM", from, "participantList", participantList);
  // Update UI with participant list
});

// Display mode change
window.addEventListener("free4talk:display-mode", (event) => {
  const { from, data: displayMode } = event.detail;
  console.info("FROM", from, "display-mode", displayMode);
  // Handle auto-mute when minimized. Piano Tap stores mute state in Zustand
  // and does not auto-unmute when returning to NORMAL.
  if (displayMode === "MINIMIZED") {
    usePianoTapStore.getState().setMuted(true);
  }
});

// Initialization complete
window.addEventListener("free4talk:ready", (event) => {
  console.info("FREE4TALK READY", event.detail);
});

// Message from another participant
window.addEventListener("free4talk:message", (event) => {
  const { from, data: message } = event.detail;
  console.info("MESSAGE from", from, ":", message);
  // Display message in UI
});
```

## 4. Send Messages

### Send a Message

```javascript
// Using the Free4Talk client
free4Talk.sendMessage("participant-id", "Hello!");
// Or directly:
free4Talk.sendMessage("participant-id", "Hello!");
```

### Send TCP Message (Reliable)

```javascript
free4Talk.sendTcpMessage("participant-id", "Important data");
```

### Send UDP Message (Best-Effort, Real-Time)

```javascript
free4Talk.sendUdpMessage("participant-id", "Real-time data");
```

## 5. Participant Profiles

This app does not render name/avatar iframes; the Free4Talk host renders participant profiles. Participant info is received through the `free4talk:me` and `free4talk:participant-list` events.

## 6. Display Mode Handling

When `DISPLAY_MODE` is `MINIMIZED`, the app must be silent. Piano Tap stores the mode in `useFree4TalkStore` and mutes its game audio in `App.tsx`; it does not auto-unmute when returning to `NORMAL` so an explicit mute is respected.

## 7. Full Integration Example

```javascript
import { useEffect } from "react";

function Free4TalkIntegration() {
  useEffect(() => {
    const free4Talk = window.Free4Talk();

    // Event listeners
    const onMe = (event) => {
      const { from, data: me } = event.detail;
      console.info("ME", me);
    };

    const onParticipantList = (event) => {
      const { from, data: participantList } = event.detail;
      console.info("PARTICIPANT_LIST", participantList);
    };

    const onDisplayMode = (event) => {
      const { from, data: displayMode } = event.detail;
      if (displayMode === "MINIMIZED") {
        usePianoTapStore.getState().setMuted(true);
      }
    };

    const onReady = (event) => {
      console.info("FREE4TALK READY");
      free4Talk.sendReady();
    };

    const onMessage = (event) => {
      const { from, data: message } = event.detail;
      console.info("MESSAGE from", from, ":", message);
    };

    // Add event listeners
    window.addEventListener("free4talk:me", onMe);
    window.addEventListener("free4talk:participant-list", onParticipantList);
    window.addEventListener("free4talk:display-mode", onDisplayMode);
    window.addEventListener("free4talk:ready", onReady);
    window.addEventListener("free4talk:message", onMessage);

    // Send ready after initialization
    const timeoutId = setTimeout(() => {
      free4Talk.sendReady();
    }, 1000);

    return () => {
      clearTimeout(timeoutId);
      window.removeEventListener("free4talk:me", onMe);
      window.removeEventListener(
        "free4talk:participant-list",
        onParticipantList,
      );
      window.removeEventListener("free4talk:display-mode", onDisplayMode);
      window.removeEventListener("free4talk:ready", onReady);
      window.removeEventListener("free4talk:message", onMessage);
    };
  }, []);

  return null;
}

export default Free4TalkIntegration;
```

## 8. Free4Talk Client API

The app uses the `window.Free4Talk()` client directly (`public/free4talk.js`):

| Function                     | Description                            |
| ---------------------------- | -------------------------------------- |
| `sendReady()`                | Send the initialization ready signal   |
| `sendMessage(to, data)`      | Send a message to a participant        |
| `sendTcpMessage(to, data)`   | Send a TCP-reliable message            |
| `sendUdpMessage(to, data)`   | Send a UDP-best-effort message         |

## 9. Message Protocol Details

### Message Object Structure

```javascript
{
  cmd: "MESSAGE",           // Message command
  protocol: "TCP" | "UDP",  // Protocol type
  to: "participant-id",     // Target participant ID (or "id1|id2" for multiple)
  data: "message content"   // Message data string
}
```

### Sending Messages

```javascript
// TCP (reliable)
free4Talk.sendTcpMessage("participant-id", "Important data");

// UDP (best-effort, real-time)
free4Talk.sendUdpMessage("participant-id", "Real-time data");

// Direct API
free4Talk.sendMessage("participant-id", "Hello!", { protocol: "TCP" });
free4Talk.sendMessage("participant-id", "Hello!", { protocol: "UDP" });
```

## 10. Best Practices

- Always validate `event.origin` before processing messages
- Handle all five event types: `free4talk:me`, `free4talk:participant-list`, `free4talk:display-mode`, `free4talk:ready`, `free4talk:message`
- Mute audio when display mode is MINIMIZED
- Use TCP for important data, UDP for real-time time-sensitive data
- Participant IDs are temporary - subscribe to `free4talk:participant-list` for updates
- Keep UI responsive during message handling
