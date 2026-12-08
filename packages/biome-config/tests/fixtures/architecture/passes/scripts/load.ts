// A script outside packages/ may make a request.
const response = await fetch("https://example.com");
console.log(response.status);
