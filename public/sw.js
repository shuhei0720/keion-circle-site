// 通知を受け取って出す。画面の保存（オフライン対応）はしない。
self.addEventListener('push', (event) => {
  const { title, body, path } = event.data.json()
  // 前の知らせは置き換えない（日時の変更のあとに場所の変更が来たときなど、読む前に消えてしまう）
  event.waitUntil(self.registration.showNotification(title, { body, icon: '/icon-192.png', data: { path } }))
})

// 新しい画面で開く。書きかけの画面は動かさない
self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  event.waitUntil(self.clients.openWindow(event.notification.data.path))
})

// 新しい sw.js を、画面を閉じるのを待たずに使う
self.addEventListener('install', () => self.skipWaiting())
