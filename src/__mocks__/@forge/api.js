export const requestJira = jest.fn();
export const requestConfluence = jest.fn();
export const route = (strings, ...values) => strings.reduce((value, part, index) => value + (values[index] || '') + part, '');
export const asUser = jest.fn(() => ({ requestJira }));
export const asApp = jest.fn(() => ({ requestJira }));
export default { requestJira, requestConfluence, route, asUser, asApp };
