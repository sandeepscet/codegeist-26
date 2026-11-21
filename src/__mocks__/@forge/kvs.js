const makeEntityMock = () => ({
  get: jest.fn(),
  set: jest.fn(),
  query: jest.fn()
});

const entityMocks = {};

export const entity = jest.fn((name) => {
  if (!entityMocks[name]) entityMocks[name] = makeEntityMock();
  return entityMocks[name];
});

export const __resetAll = () => {
  Object.keys(entityMocks).forEach((k) => delete entityMocks[k]);
  entity.mockClear();
};

export const kvs = { entity };
export default { entity };
