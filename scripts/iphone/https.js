// 手元のサイト（http://localhost:3000）を、本物と同じ住所の https で開くための中継。録画の Mac の中だけで使う。
// 使い方: node scripts/iphone/https.js <証明書の鍵> <証明書>
import fs from 'node:fs'
import http from 'node:http'
import https from 'node:https'

const [key, cert] = process.argv.slice(2).map((file) => fs.readFileSync(file))

https
  .createServer({ key, cert }, (request, response) => {
    const headers = { ...request.headers, 'x-forwarded-proto': 'https', 'x-forwarded-host': request.headers.host }
    const onward = http.request({ host: 'localhost', port: 3000, method: request.method, path: request.url, headers }, (answer) => {
      response.writeHead(answer.statusCode, answer.headers)
      answer.pipe(response)
    })
    onward.on('error', () => response.destroy())
    request.pipe(onward)
  })
  .listen(443)
