# explorar

2D canyon stunt bike racing game with loops, flips, Firebase sign-in, and leaderboards.

## Controls
- **Up / W**: Accelerate
- **Down / S**: Brake / Reverse
- **Left / A**: Lean back (Backflip)
- **Right / D**: Lean forward (Frontflip)
- **Space / R**: Restart track
- **P / Escape**: Pause
- On touch devices, use the on-screen corner pedals.

## Firebase Setup (for live GitHub Pages hosting)
This project uses the configured Firebase project (`computer-lap`). After deploying:
1. Open **Firebase Console → Authentication → Sign-in method** and enable **Google** and **Email/Password**.
2. Open **Authentication → Settings → Authorized domains** and add your live domain (for example `your-username.github.io`).
3. Create a **Firestore Database** and allow authenticated reads/writes on the `explorar_records` collection to sync the global leaderboard.

## Local Development & Build
```bash
npm install
npm run dev
npm run build
```
The production build outputs static HTML, CSS, and JS files into `dist/` ready for GitHub Pages.
