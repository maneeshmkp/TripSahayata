import http from 'k6/http';
import { check, sleep } from 'k6';

const BASE_URL = 'http://localhost:8080';

export const options = {
  vus: 275,
  duration: '30s',
};

export function setup() {
  const email = __ENV.K6_EMAIL;
  const password = __ENV.K6_PASSWORD;

  if (!email || !password) {
    throw new Error('K6_EMAIL and K6_PASSWORD are required');
  }

  const loginRes = http.post(
    `${BASE_URL}/api/v1/auth/login`,
    JSON.stringify({
      email: email,
      password: password,
    }),
    {
      headers: {
        'Content-Type': 'application/json',
      },
    }
  );

  check(loginRes, {
    'login successful': (r) => r.status === 200,
  });

  if (loginRes.status !== 200) {
    throw new Error(
      `Login failed: ${loginRes.status} ${loginRes.body}`
    );
  }

  const body = loginRes.json();

  // Handle common response shapes
  const token =
    body.accessToken ||
    body.token ||
    body.data?.accessToken ||
    body.data?.token;

  if (!token) {
    throw new Error(`JWT token not found in login response: ${loginRes.body}`);
  }

  return { token };
}

export default function (data) {
  const res = http.get(`${BASE_URL}/api/v1/itineraries`, {
    headers: {
      Authorization: `Bearer ${data.token}`,
    },
  });

  check(res, {
    'itineraries returns 200': (r) => r.status === 200,
  });

  sleep(1);
}