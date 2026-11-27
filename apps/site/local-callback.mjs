// The registered provider callbacks return to the studio in the user's browser.
export function localCallback(platform) {
  return (request, response) => {
    response.setHeader('Cache-Control', 'no-store')
    response.setHeader('Referrer-Policy', 'no-referrer')
    if (request.method !== 'GET') {
      response.setHeader('Allow', 'GET')
      response.statusCode = 405
      return response.end()
    }
    const query = new URL(request.url, 'http://localhost').search
    response.setHeader(
      'Location',
      'http://localhost:3000/api/social/' + platform + '/callback' + query,
    )
    response.statusCode = 302
    response.end()
  }
}
