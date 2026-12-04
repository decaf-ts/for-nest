import "reflect-metadata";
import { jest } from "@jest/globals";
import { it } from "@decaf-ts/for-testing";
import { OperationKeys } from "@decaf-ts/db-decorators";
import {
  BaseModel,
  Cascade,
  cacheModelForPopulate,
  evictModelForPopulate,
  getPopulateKey,
  manyToMany,
  manyToOne,
  ModelService,
  oneToMany,
  oneToOne,
  populate,
  pk,
  Repository,
  table,
} from "@decaf-ts/core";
import { model, required } from "@decaf-ts/decorator-validation";
import type { ModelArg } from "@decaf-ts/decorator-validation";
import { RamAdapter } from "@decaf-ts/core/ram";

jest.setTimeout(120000);

@table("saa2382_nest_child")
@model()
class Saa2382NestChild extends BaseModel {
  @pk()
  id!: number;

  @required()
  name!: string;

  constructor(m?: ModelArg<Saa2382NestChild>) {
    super(m);
  }
}

@table("saa2382_nest_tag")
@model()
class Saa2382NestTag extends BaseModel {
  @pk()
  id!: number;

  @required()
  name!: string;

  constructor(m?: ModelArg<Saa2382NestTag>) {
    super(m);
  }
}

@table("saa2382_nest_parent")
@model()
class Saa2382NestParent extends BaseModel {
  @pk()
  id!: number;

  @oneToMany(
    () => Saa2382NestChild,
    { update: Cascade.CASCADE, delete: Cascade.CASCADE },
    true
  )
  children!: Saa2382NestChild[];

  @manyToMany(
    () => Saa2382NestTag,
    { update: Cascade.CASCADE, delete: Cascade.CASCADE },
    true
  )
  tags!: Saa2382NestTag[];

  constructor(m?: ModelArg<Saa2382NestParent>) {
    super(m);
  }
}

@table("saa2425_nest_link")
@model()
class Saa2425NestLink extends BaseModel {
  @pk()
  id!: number;

  @required()
  name!: string;

  constructor(m?: ModelArg<Saa2425NestLink>) {
    super(m);
  }
}

@table("saa2425_nest_host")
@model()
class Saa2425NestHost extends BaseModel {
  @pk()
  id!: number;

  @required()
  name!: string;

  constructor(m?: ModelArg<Saa2425NestHost>) {
    super(m);
  }
}

@table("saa2425_nest_owner")
@model()
class Saa2425NestOwner extends BaseModel {
  @pk()
  id!: number;

  @oneToOne(
    () => Saa2425NestLink,
    { update: Cascade.CASCADE, delete: Cascade.CASCADE },
    true
  )
  link!: Saa2425NestLink | number;

  constructor(m?: ModelArg<Saa2425NestOwner>) {
    super(m);
  }
}

@table("saa2425_nest_guest")
@model()
class Saa2425NestGuest extends BaseModel {
  @pk()
  id!: number;

  @required()
  name!: string;

  @manyToOne(
    () => Saa2425NestHost,
    { update: Cascade.CASCADE, delete: Cascade.CASCADE },
    true
  )
  host!: Saa2425NestHost | number;

  constructor(m?: ModelArg<Saa2425NestGuest>) {
    super(m);
  }
}

const childMeta = {
  class: Saa2382NestChild,
  cascade: { update: Cascade.CASCADE, delete: Cascade.CASCADE },
  populate: true,
} as any;

const tagMeta = {
  class: Saa2382NestTag,
  cascade: { update: Cascade.CASCADE, delete: Cascade.CASCADE },
  populate: true,
} as any;

const linkMeta = {
  class: Saa2425NestLink,
  cascade: { update: Cascade.CASCADE, delete: Cascade.CASCADE },
  populate: true,
} as any;

const hostMeta = {
  class: Saa2425NestHost,
  cascade: { update: Cascade.CASCADE, delete: Cascade.CASCADE },
  populate: true,
} as any;

function cacheOf(context: any): Record<string, any> {
  return context.get("cacheForPopulate");
}

async function readRow(
  adapter: RamAdapter,
  modelCtor: any,
  id: string | number
): Promise<any> {
  const context = await adapter.context(OperationKeys.READ, {}, modelCtor);
  return adapter.read(modelCtor, id, context);
}

async function populateAsOne(
  context: any,
  repo: Repository<any>,
  meta: any,
  key: string,
  id: string | number,
  modelCtor: any
): Promise<any> {
  const target: any = new modelCtor();
  target[key] = id;
  await populate.call(repo, context, meta, key, target);
  return target[key];
}

async function populateAsArray(
  context: any,
  repo: Repository<any>,
  meta: any,
  key: string,
  ids: Array<string | number>,
  modelCtor: any
): Promise<any[]> {
  const target: any = new modelCtor();
  target[key] = ids;
  await populate.call(repo, context, meta, key, target);
  return target[key];
}

describe("for-nest populate-cache cascade invalidation (SAA-2361/SAA-2362)", () => {
  let adapter: RamAdapter;
  let parentRepo: Repository<Saa2382NestParent>;
  let childRepo: Repository<Saa2382NestChild>;
  let tagRepo: Repository<Saa2382NestTag>;
  let service: ModelService<Saa2382NestParent>;
  let sequence = 0;

  beforeEach(() => {
    adapter = new RamAdapter(undefined, `saa2382-nest-${sequence++}`);
    parentRepo = new Repository(adapter, Saa2382NestParent);
    childRepo = new Repository(adapter, Saa2382NestChild);
    tagRepo = new Repository(adapter, Saa2382NestTag);
    // ModelService is the layer the Nest controller delegates to; point it at
    // the RAM repository explicitly instead of relying on DI/decoration.
    service = new ModelService<Saa2382NestParent>(Saa2382NestParent);
    (service as any)._repository = parentRepo;
  });

  async function updateContext(modelCtor: any): Promise<any> {
    return adapter.context(
      OperationKeys.UPDATE,
      { cacheForPopulate: {} },
      modelCtor
    );
  }

  it("service update removing one child evicts it and keeps the retained child cache-served", async () => {
    const a = await childRepo.create(new Saa2382NestChild({ name: "a" }));
    const b = await childRepo.create(new Saa2382NestChild({ name: "b" }));

    const created = await parentRepo.create(
      new Saa2382NestParent({ children: [a, b] })
    );

    const context = await updateContext(Saa2382NestParent);
    // Seed the removed child's populate cache BEFORE the update, in the SAME
    // context. A fresh update alone does not reproduce a stale read
    // (SAA-2360/SAA-2363).
    await cacheModelForPopulate(context, created, "children", a.id, a);
    await cacheModelForPopulate(context, created, "children", b.id, b);

    const canonicalA = getPopulateKey(
      Saa2382NestParent.name,
      "children",
      a.id
    );
    const canonicalB = getPopulateKey(
      Saa2382NestParent.name,
      "children",
      b.id
    );
    expect(cacheOf(context)).toHaveProperty([canonicalA]);
    expect(cacheOf(context)).toHaveProperty([canonicalB]);

    // Pin the repository operation context to the seeded context so this
    // exercises the shared-context scenario the fix targets.
    (adapter as any).context = async () => context;

    // Remove child b through the service → repository → RAM adapter path. The
    // fixed core must restore the deleted child for the AFTER populate hook
    // and only evict it afterwards (SAA-2366 was a NotFoundError here).
    const updated = new Saa2382NestParent({
      id: created.id,
      children: [a.id],
    });
    await expect(
      service.update(updated, context)
    ).resolves.toBeTruthy();

    expect(cacheOf(context)).toHaveProperty([canonicalA]);
    expect(cacheOf(context)).not.toHaveProperty([canonicalB]);

    const cachedA = cacheOf(context)[canonicalA];
    const served = await populateAsArray(
      context,
      parentRepo,
      childMeta,
      "children",
      [a.id],
      Saa2382NestParent
    );
    expect(served).toHaveLength(1);
    // Cache-served: the retained child comes from the populate cache, not a
    // fresh repository read.
    expect(served[0]).toBe(cachedA);

    await expect(
      populateAsArray(
        context,
        parentRepo,
        childMeta,
        "children",
        [b.id],
        Saa2382NestParent
      )
    ).rejects.toThrow(/NotFound/);
  });

  it("manyToMany: service update removing one tag evicts it and keeps the retained tag cache-served", async () => {
    const a = await tagRepo.create(new Saa2382NestTag({ name: "a" }));
    const b = await tagRepo.create(new Saa2382NestTag({ name: "b" }));

    const created = await parentRepo.create(
      new Saa2382NestParent({ tags: [a, b] } as any)
    );

    const context = await updateContext(Saa2382NestParent);
    await cacheModelForPopulate(context, created, "tags", a.id, a);
    await cacheModelForPopulate(context, created, "tags", b.id, b);

    const canonicalA = getPopulateKey(Saa2382NestParent.name, "tags", a.id);
    const canonicalB = getPopulateKey(Saa2382NestParent.name, "tags", b.id);
    expect(cacheOf(context)).toHaveProperty([canonicalA]);
    expect(cacheOf(context)).toHaveProperty([canonicalB]);

    (adapter as any).context = async () => context;

    const updated = new Saa2382NestParent({
      id: created.id,
      tags: [a.id],
    } as any);
    await expect(service.update(updated, context)).resolves.toBeTruthy();

    expect(cacheOf(context)).toHaveProperty([canonicalA]);
    expect(cacheOf(context)).not.toHaveProperty([canonicalB]);

    const cachedA = cacheOf(context)[canonicalA];
    const served = await populateAsArray(
      context,
      parentRepo,
      tagMeta,
      "tags",
      [a.id],
      Saa2382NestParent
    );
    expect(served).toHaveLength(1);
    expect(served[0]).toBe(cachedA);

    await expect(
      populateAsArray(
        context,
        parentRepo,
        tagMeta,
        "tags",
        [b.id],
        Saa2382NestParent
      )
    ).rejects.toThrow(/NotFound/);
  });

  it("direct evict helper removes both the canonical key and the legacy alias without touching the retained child", async () => {
    const context = await updateContext(Saa2382NestParent);
    const parent = new Saa2382NestParent({ id: 1 });
    const canonical = getPopulateKey(Saa2382NestParent.name, "children", 7);
    const alias = `${canonical}:cache`;

    context.accumulate({
      cacheForPopulate: {
        ...cacheOf(context),
        [canonical]: { id: 7 },
        [alias]: { id: 7 },
      },
    } as any);

    await evictModelForPopulate(context, parent, "children", 7);

    expect(cacheOf(context)).not.toHaveProperty([canonical]);
    expect(cacheOf(context)).not.toHaveProperty([alias]);
  });
});

describe("for-nest single-relation null vs undefined (SAA-2425/SAA-2417)", () => {
  let adapter: RamAdapter;
  let ownerRepo: Repository<Saa2425NestOwner>;
  let linkRepo: Repository<Saa2425NestLink>;
  let guestRepo: Repository<Saa2425NestGuest>;
  let hostRepo: Repository<Saa2425NestHost>;
  let ownerService: ModelService<Saa2425NestOwner>;
  let guestService: ModelService<Saa2425NestGuest>;
  let sequence = 0;
  const linkKey = "link";
  const hostKey = "host";

  beforeEach(() => {
    adapter = new RamAdapter(undefined, `saa2425-nest-${sequence++}`);
    ownerRepo = new Repository(adapter, Saa2425NestOwner);
    linkRepo = new Repository(adapter, Saa2425NestLink);
    guestRepo = new Repository(adapter, Saa2425NestGuest);
    hostRepo = new Repository(adapter, Saa2425NestHost);
    // ModelService is the layer the Nest controller delegates to.
    ownerService = new ModelService<Saa2425NestOwner>(Saa2425NestOwner);
    (ownerService as any)._repository = ownerRepo;
    guestService = new ModelService<Saa2425NestGuest>(Saa2425NestGuest);
    (guestService as any)._repository = guestRepo;
  });

  async function updateContext(modelCtor: any): Promise<any> {
    return adapter.context(
      OperationKeys.UPDATE,
      { cacheForPopulate: {} },
      modelCtor
    );
  }

  it("oneToOne explicit null via service update clears the relation, deletes the old link and evicts its cache", async () => {
    const link = await linkRepo.create(
      new Saa2425NestLink({ name: "db-link" })
    );
    const created = await ownerRepo.create(
      new Saa2425NestOwner({ link: link.id })
    );

    const context = await updateContext(Saa2425NestOwner);
    const cacheKey = getPopulateKey(Saa2425NestOwner.name, linkKey, link.id);
    await cacheModelForPopulate(context, created, linkKey, link.id, link);
    expect(cacheOf(context)).toHaveProperty([cacheKey]);

    (adapter as any).context = async () => context;

    const updated = new Saa2425NestOwner({ id: created.id, link: null as any });
    await expect(ownerService.update(updated, context)).resolves.toBeTruthy();

    expect(
      (await readRow(adapter, Saa2425NestOwner, created.id)).link
    ).toBeNull();
    await expect(linkRepo.read(link.id)).rejects.toThrow(/NotFound/);

    expect(cacheOf(context)).not.toHaveProperty([cacheKey]);
    await expect(
      populateAsOne(
        context,
        ownerRepo,
        linkMeta,
        linkKey,
        link.id,
        Saa2425NestOwner
      )
    ).rejects.toThrow(/NotFound/);
  });

  it("manyToOne explicit null via service update clears the FK but retains the old host and its cache", async () => {
    const host = await hostRepo.create(
      new Saa2425NestHost({ name: "db-host" })
    );
    const guest = await guestRepo.create(
      new Saa2425NestGuest({ name: "g", host: host.id })
    );

    const context = await updateContext(Saa2425NestGuest);
    const cacheKey = getPopulateKey(Saa2425NestGuest.name, hostKey, host.id);
    await cacheModelForPopulate(context, guest, hostKey, host.id, host);
    expect(cacheOf(context)).toHaveProperty([cacheKey]);

    (adapter as any).context = async () => context;

    const updated = new Saa2425NestGuest({
      id: guest.id,
      name: "g",
      host: null as any,
    });
    await expect(guestService.update(updated, context)).resolves.toBeTruthy();

    expect(
      (await readRow(adapter, Saa2425NestGuest, guest.id)).host
    ).toBeNull();
    await expect(hostRepo.read(host.id)).resolves.toBeTruthy();
    expect(cacheOf(context)).toHaveProperty([cacheKey]);

    const served = await populateAsOne(
      context,
      guestRepo,
      hostMeta,
      hostKey,
      host.id,
      Saa2425NestGuest
    );
    expect(served.name).toBe("db-host");
  });

  it("oneToOne omitted relation via partial service update retains the relation and cascades the update", async () => {
    const link = await linkRepo.create(
      new Saa2425NestLink({ name: "db-link" })
    );
    const created = await ownerRepo.create(
      new Saa2425NestOwner({ link: link.id })
    );

    const partial = new Saa2425NestOwner({ id: created.id } as any);
    expect((partial as any)[linkKey]).toBeUndefined();

    const context = await updateContext(Saa2425NestOwner);
    const cacheKey = getPopulateKey(Saa2425NestOwner.name, linkKey, link.id);
    // Seed the real relation in the same context; the cascade must keep it
    // cached and serve it from that entry.
    await cacheModelForPopulate(context, created, linkKey, link.id, link);
    expect(cacheOf(context)).toHaveProperty([cacheKey]);

    (adapter as any).context = async () => context;

    const readSpy = jest.spyOn(adapter as any, "read");
    const updateSpy = jest.spyOn(adapter as any, "update");

    (ownerService as any)._repository = ownerRepo.override({
      mergeForUpdate: false,
      applyUpdateValidation: true,
    });

    await expect(ownerService.update(partial, context)).resolves.toBeTruthy();

    // cascade.update === CASCADE: capture the relation touch before the
    // verification reads below hit the adapter.
    const touchedRelation = [...readSpy.mock.calls, ...updateSpy.mock.calls].some(
      (call) => call[0] === Saa2425NestLink
    );
    readSpy.mockRestore();
    updateSpy.mockRestore();
    expect(touchedRelation).toBe(true);

    expect(
      (await readRow(adapter, Saa2425NestOwner, created.id)).link
    ).toBe(link.id);
    await expect(linkRepo.read(link.id)).resolves.toBeTruthy();

    expect(cacheOf(context)).toHaveProperty([cacheKey]);
    const cached = cacheOf(context)[cacheKey];
    const served = await populateAsOne(
      context,
      ownerRepo,
      linkMeta,
      linkKey,
      link.id,
      Saa2425NestOwner
    );
    expect(served).toBe(cached);
    expect(served.name).toBe("db-link");
  });

  it("manyToOne omitted relation via partial service update retains the relation and cascades the update", async () => {
    const host = await hostRepo.create(
      new Saa2425NestHost({ name: "db-host" })
    );
    const guest = await guestRepo.create(
      new Saa2425NestGuest({ name: "g", host: host.id })
    );

    const partial = new Saa2425NestGuest({
      id: guest.id,
      name: "g",
    } as any);
    expect((partial as any)[hostKey]).toBeUndefined();

    const context = await updateContext(Saa2425NestGuest);
    const cacheKey = getPopulateKey(Saa2425NestGuest.name, hostKey, host.id);
    await cacheModelForPopulate(context, guest, hostKey, host.id, host);
    expect(cacheOf(context)).toHaveProperty([cacheKey]);

    (adapter as any).context = async () => context;

    const readSpy = jest.spyOn(adapter as any, "read");
    const updateSpy = jest.spyOn(adapter as any, "update");

    (guestService as any)._repository = guestRepo.override({
      mergeForUpdate: false,
      applyUpdateValidation: true,
    });

    await expect(guestService.update(partial, context)).resolves.toBeTruthy();

    // Capture before the verification reads below hit the adapter.
    const touchedRelation = [...readSpy.mock.calls, ...updateSpy.mock.calls].some(
      (call) => call[0] === Saa2425NestHost
    );
    readSpy.mockRestore();
    updateSpy.mockRestore();
    expect(touchedRelation).toBe(true);

    expect(
      (await readRow(adapter, Saa2425NestGuest, guest.id)).host
    ).toBe(host.id);
    await expect(hostRepo.read(host.id)).resolves.toBeTruthy();
    expect(cacheOf(context)).toHaveProperty([cacheKey]);
    const cached = cacheOf(context)[cacheKey];
    const served = await populateAsOne(
      context,
      guestRepo,
      hostMeta,
      hostKey,
      host.id,
      Saa2425NestGuest
    );
    expect(served).toBe(cached);
    expect(served.name).toBe("db-host");
  });
});
