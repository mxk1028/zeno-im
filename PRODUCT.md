# Product

## Register

product

## Users

Zeno is for a small private team using a self-hosted OpenIM deployment on a local network. Users need to register or sign in with a normal account, see recent conversations quickly, exchange messages, and understand connection status without reading technical setup details.

## Product Purpose

Zeno provides a polished Vue 3 chat client and a small local account API for OpenIM. Success means a user can create an account, log in with a password, connect to the deployed IM server without seeing OpenIM secrets or tokens, read conversation context, send messages, and recover gracefully from network or SDK errors.

## Brand Personality

Calm, precise, composed. The interface should feel like a serious daily communication tool: focused, responsive, and quietly refined.

## Anti-references

Avoid marketing-page composition, decorative dashboards, toy chat mockups, noisy social-app styling, and generic dark purple SaaS visuals. Do not hide core chat state behind oversized cards or tutorial copy.

## Design Principles

- Make connection state visible without interrupting the chat flow.
- Prioritize scanning: conversations, participants, timestamps, unread state, and message status must be legible at a glance.
- Keep controls familiar and fast: standard inputs, icon buttons, predictable layout, strong keyboard behavior.
- Design for degraded states: empty conversations, login errors, reconnecting, and SDK loading should all feel intentional.
- Let the app surface real OpenIM behavior instead of faking success.

## Accessibility & Inclusion

Target WCAG AA contrast for text and controls. Support keyboard navigation, visible focus states, reduced motion preferences, and color-independent status indicators.
