export const requestJira = jest.fn();
export const requestConfluence = jest.fn();
export const route = (strings, ...values) => strings.reduce((value, part, index) => value + part + (values[index] || ''), '');
export const asUser = jest.fn(() => ({ requestJira, requestConfluence }));
export const asApp = jest.fn(() => ({ requestJira, requestConfluence }));
export default { requestJira, requestConfluence, route, asUser, asApp };
