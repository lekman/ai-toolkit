declare const axios: ((url: string) => Promise<unknown>) & {
  get(url: string): Promise<unknown>;
};

export class Requests {
  static load(url: string): Promise<Response> {
    return fetch(url); // expect: plugin/no-requests
  }

  static open(): XMLHttpRequest {
    return new XMLHttpRequest(); // expect: plugin/no-requests
  }

  static call(url: string): Promise<unknown> {
    return axios(url); // expect: plugin/no-requests
  }

  static get(url: string): Promise<unknown> {
    return axios.get(url); // expect: plugin/no-requests
  }
}

// Type arguments do not hide a call.
export class TypedRequests {
  static call(url: string): Promise<unknown> {
    return axios<unknown>(url); // expect: plugin/no-requests
  }

  static get(url: string): Promise<unknown> {
    return axios.get<unknown>(url); // expect: plugin/no-requests
  }
}
