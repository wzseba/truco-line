import type { CreateUserInput, PublicUserDto, UserRecord, UserRepository } from './repository.js';
import { toPublicUser } from './repository.js';

export class UserService {
  private readonly repository: UserRepository;

  constructor(repository: UserRepository) {
    this.repository = repository;
  }

  async createUser(input: CreateUserInput): Promise<UserRecord> {
    return this.repository.create(input);
  }

  async findByUsername(username: string): Promise<UserRecord | null> {
    return this.repository.findByUsername(username);
  }

  async findPublicById(userId: string): Promise<PublicUserDto | null> {
    const user = await this.repository.findById(userId);
    if (!user) {
      return null;
    }
    return toPublicUser(user);
  }
}
